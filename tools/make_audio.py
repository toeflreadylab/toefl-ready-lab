#!/usr/bin/env python3
"""Synthesize every clip in tools/audio_manifest.json into audio/test_NNN/*.mp3.

Build-time tool only: the finished app just plays the bundled MP3 files and needs none of this.

    python tools/make_audio.py --engine kokoro                 # all tests, skip up-to-date clips
    python tools/make_audio.py --engine kokoro --tests 1 2 3   # selected tests
    python tools/make_audio.py --engine edge --tests 1 --out audio/_voice_comparison/edge

Engines
    kokoro  local neural TTS (kokoro-onnx). Needs --models DIR containing kokoro-v1.0.onnx and
            voices-v1.0.bin. Fully offline.
    edge    Microsoft Edge online neural voices via the edge-tts package (needs internet while
            generating; sends the transcript text to Microsoft).

After synthesis it writes data/tests/test_NNN/audio.json  {file: seconds}  which the app uses
for timers and progress bars, and tools/audio_index.json (text hashes, so unchanged clips are
skipped on the next run).
"""
import argparse
import asyncio
import hashlib
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RATE = 24000
BITRATE = 48

VOICES = {
    "kokoro": {
        "us_f1": "af_heart", "us_f2": "af_bella", "us_m1": "am_michael", "us_m2": "am_fenrir",
        "uk_f1": "bf_emma", "uk_m1": "bm_george",
        # Kokoro has no Australian voices: a second pair of British voices keeps speakers distinct.
        "au_f1": "bf_isabella", "au_m1": "bm_fable",
    },
    "edge": {
        "us_f1": "en-US-AvaNeural", "us_f2": "en-US-EmmaNeural", "us_m1": "en-US-AndrewNeural",
        "us_m2": "en-US-BrianNeural", "uk_f1": "en-GB-SoniaNeural", "uk_m1": "en-GB-RyanNeural",
        "au_f1": "en-AU-NatashaNeural", "au_m1": "en-AU-WilliamNeural",
    },
}
KOKORO_LANG = {"a": "en-us", "b": "en-gb"}

# Speaking rate by clip kind and difficulty tier (1.0 = the voice's natural pace).
TIER_SPEED = {"intermediate": 0.93, "upper_intermediate": 0.98, "advanced": 1.03, "very_advanced": 1.07}
KIND_SPEED = {"repeat": 0.94, "lcr": 0.98, "interview": 0.97, "interview_intro": 0.97}
GAP = {"conversation": 0.42, "default": 0.3}
LEAD, TAIL = 0.30, 0.45


def tier_of(test_no):
    return ("intermediate" if test_no <= 10 else "upper_intermediate" if test_no <= 25
            else "advanced" if test_no <= 40 else "very_advanced")


def clip_speed(kind, test_no, module):
    s = TIER_SPEED[tier_of(test_no)] * KIND_SPEED.get(kind, 1.0)
    if module == "lower":
        s *= 0.95
    elif module == "upper":
        s *= 1.03
    return round(min(1.15, max(0.85, s)), 3)


def clip_hash(engine, clip, speed):
    payload = json.dumps([engine, VOICES[engine], clip["segments"], speed, RATE, BITRATE], sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:20]


def spoken(text):
    """Light normalisation so the voice reads naturally."""
    t = text.replace("’", "'").replace("“", '"').replace("”", '"')
    t = re.sub(r"\s*[—–]\s*", ", ", t)
    t = re.sub(r"\bp\.m\.", "p m", t)
    t = re.sub(r"\ba\.m\.", "a m", t)
    return re.sub(r"\s+", " ", t).strip()


class Kokoro:
    def __init__(self, models):
        import numpy as np
        from kokoro_onnx import Kokoro as K
        self.np = np
        self.k = K(str(Path(models) / "kokoro-v1.0.onnx"), str(Path(models) / "voices-v1.0.bin"))

    def segment(self, voice, text, speed):
        name = VOICES["kokoro"][voice]
        samples, sr = self.k.create(spoken(text), voice=name, speed=speed, lang=KOKORO_LANG[name[0]])
        samples = self.np.asarray(samples, dtype=self.np.float32)
        if sr != RATE:
            raise RuntimeError(f"unexpected sample rate {sr}")
        return self.trim(samples)

    def trim(self, x, thresh=0.004):
        np = self.np
        idx = np.where(np.abs(x) > thresh)[0]
        if len(idx) == 0:
            return x
        a, b = max(0, idx[0] - int(0.03 * RATE)), min(len(x), idx[-1] + int(0.06 * RATE))
        return x[a:b]

    def render(self, clip, speed):
        np = self.np
        gap = GAP.get(clip["kind"], GAP["default"])
        parts = [np.zeros(int(LEAD * RATE), dtype=np.float32)]
        prev = None
        for seg in clip["segments"]:
            if prev is not None:
                g = gap if seg["voice"] != prev else gap * 0.7
                parts.append(np.zeros(int(g * RATE), dtype=np.float32))
            parts.append(self.segment(seg["voice"], seg["text"], speed))
            prev = seg["voice"]
        parts.append(np.zeros(int(TAIL * RATE), dtype=np.float32))
        audio = np.concatenate(parts)
        peak = float(np.max(np.abs(audio))) or 1.0
        audio = audio * (0.89 / peak)
        return encode_mp3(np, audio), len(audio) / RATE


def encode_mp3(np, audio):
    import lameenc
    enc = lameenc.Encoder()
    enc.set_bit_rate(BITRATE)
    enc.set_in_sample_rate(RATE)
    enc.set_channels(1)
    enc.set_quality(2)
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16).tobytes()
    return bytes(enc.encode(pcm)) + bytes(enc.flush())


class Edge:
    """Online engine. Each segment arrives as 24 kHz mono 48 kbit/s CBR MP3; segments and
    silent gaps are joined at the frame level, so no decoder is required."""

    def __init__(self, _models=None):
        import numpy as np
        import edge_tts
        self.np, self.edge_tts = np, edge_tts
        self._silence = {}

    def silence(self, seconds):
        key = round(seconds, 2)
        if key not in self._silence:
            self._silence[key] = encode_mp3(self.np, self.np.zeros(int(key * RATE), dtype=self.np.float32))
        return self._silence[key]

    async def _one(self, voice, text, speed):
        pct = round((speed - 1) * 100)
        rate = f"{'+' if pct >= 0 else ''}{pct}%"
        com = self.edge_tts.Communicate(spoken(text), VOICES["edge"][voice], rate=rate)
        buf = bytearray()
        async for chunk in com.stream():
            if chunk["type"] == "audio":
                buf.extend(chunk["data"])
        if not buf:
            raise RuntimeError("no audio returned")
        return bytes(buf)

    def render(self, clip, speed):
        gap = GAP.get(clip["kind"], GAP["default"])
        out = bytearray(self.silence(LEAD))
        prev = None
        for seg in clip["segments"]:
            if prev is not None:
                out.extend(self.silence(gap))
            for attempt in range(4):
                try:
                    out.extend(asyncio.run(self._one(seg["voice"], seg["text"], speed)))
                    break
                except Exception:
                    if attempt == 3:
                        raise
                    time.sleep(2 + attempt * 3)
            prev = seg["voice"]
        out.extend(self.silence(TAIL))
        return bytes(out), len(out) * 8 / (BITRATE * 1000)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=["kokoro", "edge"], required=True)
    ap.add_argument("--models", default=str(Path.home() / "AppData" / "Local" / "TOEFL_Build" / "models"))
    ap.add_argument("--tests", nargs="*", type=int)
    ap.add_argument("--only", nargs="*", help="substring filters on file names, e.g. L_router_12")
    ap.add_argument("--out", help="alternative output root (for voice comparisons); skips audio.json")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    manifest = json.loads((ROOT / "tools" / "audio_manifest.json").read_text(encoding="utf-8"))
    index_path = ROOT / "tools" / "audio_index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() and not args.out else {}
    engine = (Kokoro if args.engine == "kokoro" else Edge)(args.models)

    done = skipped = failed = 0
    seconds_total = 0.0
    t0 = time.time()
    per_test = {}
    for clip in manifest:
        m = re.match(r"audio/test_(\d+)/(?:L_(router|lower|upper)_)?", clip["file"])
        test_no, module = int(m.group(1)), m.group(2)
        if args.tests and test_no not in args.tests:
            continue
        if args.only and not any(o in clip["file"] for o in args.only):
            continue
        speed = clip_speed(clip["kind"], test_no, module)
        h = clip_hash(args.engine, clip, speed)
        target = (ROOT / args.out / Path(clip["file"]).name) if args.out else (ROOT / clip["file"])
        entry = index.get(clip["file"])
        if not args.force and not args.out and entry and entry["hash"] == h and target.exists() and target.stat().st_size > 800:
            skipped += 1
            per_test.setdefault(test_no, {})[clip["file"]] = entry["seconds"]
            continue
        try:
            data, secs = engine.render(clip, speed)
        except Exception as e:
            failed += 1
            print(f"FAILED {clip['file']}: {type(e).__name__}: {e}", flush=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        done += 1
        seconds_total += secs
        if not args.out:
            index[clip["file"]] = {"hash": h, "seconds": round(secs, 2), "engine": args.engine}
            per_test.setdefault(test_no, {})[clip["file"]] = round(secs, 2)
            if done % 10 == 0:
                index_path.write_text(json.dumps(index, indent=0), encoding="utf-8")
        if done % 10 == 0:
            el = time.time() - t0
            print(f"  {done} clips, {seconds_total / 60:.1f} min of audio in {el / 60:.1f} min", flush=True)

    if not args.out:
        index_path.write_text(json.dumps(index, indent=0), encoding="utf-8")
        for test_no, files in per_test.items():
            p = ROOT / "data" / "tests" / f"test_{test_no:03d}" / "audio.json"
            if p.parent.exists():
                p.write_text(json.dumps(files, separators=(",", ":")), encoding="utf-8")
    print(f"done={done} skipped={skipped} failed={failed} audio={seconds_total / 60:.1f} min "
          f"elapsed={(time.time() - t0) / 60:.1f} min")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
