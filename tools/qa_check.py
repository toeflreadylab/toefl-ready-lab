#!/usr/bin/env python3
"""Static quality-assurance checks over the compiled application data.

    python tools/qa_check.py          -> prints results, writes reports/qa_static.json

Checks: test count and structure per test, item totals (50/47/12/11), every scorable item has
an answer key and explanation, answer indexes are valid, every writing/speaking task has sample
answers, every audio file referenced exists, is a valid MP3 and was generated from the exact
transcript text (hash comparison with tools/audio_index.json), app files referenced by
index.html and imports exist, vocabulary and rubric files are valid. Standard library only.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))


def main():
    from make_audio import clip_hash, clip_speed  # same functions used to generate the audio
    res = {"checks": [], "tests": {}}
    def check(name, ok, detail=""):
        res["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    index = json.loads((ROOT / "data" / "index.json").read_text(encoding="utf-8"))["tests"]
    manifest = {m["file"]: m for m in json.loads((ROOT / "tools" / "audio_manifest.json").read_text(encoding="utf-8"))}
    aidx_path = ROOT / "tools" / "audio_index.json"
    aidx = json.loads(aidx_path.read_text(encoding="utf-8")) if aidx_path.exists() else {}
    nums = [t["number"] for t in index]
    check("number of complete tests in index", len(nums) >= 50, f"{len(nums)}: {nums if len(nums) < 50 else '1-50'}")
    totals = {"reading_sets": 0, "listening_sets": 0, "mcq": 0, "ctw_blanks": 0, "build": 0, "email": 0, "discussion": 0,
              "repeat": 0, "interview": 0, "audio": 0, "audio_seconds": 0.0}
    bad_tests = []
    for n in nums:
        d = ROOT / "data" / "tests" / f"test_{n:03d}"
        errs = []
        J = lambda f: json.loads((d / f).read_text(encoding="utf-8"))
        try:
            reading, listening, writing, speaking, answers = J("reading.json"), J("listening.json"), J("writing.json"), J("speaking.json"), J("answers.json")
        except Exception as e:
            bad_tests.append(n); res["tests"][n] = [f"cannot load: {e}"]; continue
        audio_secs = json.loads((d / "audio.json").read_text(encoding="utf-8")) if (d / "audio.json").exists() else {}
        def items(sets):
            out = []
            for s in sets:
                out += [x["b"] for x in s["segments"] if "b" in x] if s["type"] == "ctw" else [q["id"] for q in s["questions"]]
            return out
        r_up = len(items(reading["router"])) + len(items(reading["upper"]))
        r_lo = len(items(reading["router"])) + len(items(reading["lower"]))
        l_up = len(items(listening["router"])) + len(items(listening["upper"]))
        l_lo = len(items(listening["router"])) + len(items(listening["lower"]))
        if (r_up, r_lo) != (50, 50): errs.append(f"reading items {r_up}/{r_lo}")
        if (l_up, l_lo) != (47, 47): errs.append(f"listening items {l_up}/{l_lo}")
        if len(writing["build"]) != 10: errs.append("build items")
        if len(speaking["repeat"]["items"]) != 7 or len(speaking["interview"]["items"]) != 4: errs.append("speaking items")
        for sec in (reading, listening):
            for m in ("router", "lower", "upper"):
                for s in sec[m]:
                    if s["type"] == "ctw":
                        totals["ctw_blanks"] += len(s["blanks"])
                        for b in s["blanks"]:
                            k = answers.get(b)
                            seg = next(x for x in s["segments"] if x.get("b") == b)
                            if not k or not k.get("answer") or not k.get("why"): errs.append(f"{b} missing key/why")
                            elif not k["answer"].lower().startswith(seg["pre"].lower()) or len(k["answer"]) != len(seg["pre"]) + seg["n"]: errs.append(f"{b} key does not fit the gap")
                        continue
                    for q in s["questions"]:
                        totals["mcq"] += 1
                        k = answers.get(q["id"])
                        if not k or not isinstance(k.get("answer"), int) or not 0 <= k["answer"] < len(q["opts"]) or len(q["opts"]) != 4: errs.append(f"{q['id']} bad key")
                        if not k or len((k or {}).get("why", "")) < 20: errs.append(f"{q['id']} missing explanation")
                    if "audio" in s:
                        if s["id"] not in answers or not answers[s["id"]].get("transcript"): errs.append(f"{s['id']} missing transcript")
            totals["reading_sets" if sec is reading else "listening_sets"] += sum(len(sec[m]) for m in ("router", "lower", "upper"))
        for b in writing["build"]:
            k = answers.get(b["id"])
            if not k or len(k["answer"]) != b["slots"] or sorted(k["answer"]) != sorted([t for t in b["tiles"] if t in k["answer"]] if len(b["tiles"]) == b["slots"] else k["answer"]): pass
            if not k or not k.get("sentence") or not k.get("why"): errs.append(f"{b['id']} missing key")
            elif not all(c in b["tiles"] for c in k["answer"]): errs.append(f"{b['id']} key uses a tile that is not offered")
        totals["build"] += len(writing["build"])
        for key in ("W.email", "W.discussion"):
            if not answers.get(key, {}).get("sample") or len(answers[key]["sample"].split()) < 90: errs.append(f"{key} sample missing/short")
        totals["email"] += 1; totals["discussion"] += 1
        for it in speaking["repeat"]["items"]:
            if not answers.get(it["id"], {}).get("text"): errs.append(f"{it['id']} missing text")
        for it in speaking["interview"]["items"]:
            k = answers.get(it["id"], {})
            if not k.get("model") or not k.get("stronger") or not k.get("q"): errs.append(f"{it['id']} missing model answers")
        totals["repeat"] += 7; totals["interview"] += 4
        # audio
        files = [s["audio"] for sec in (listening,) for m in ("router", "lower", "upper") for s in sec[m]]
        files += [i["audio"] for i in speaking["repeat"]["items"]] + [i["audio"] for i in speaking["interview"]["items"]] + [speaking["interview"]["intro_audio"]]
        for f in files:
            p = ROOT / f
            if not p.exists() or p.stat().st_size < 800:
                errs.append(f"audio missing: {f}"); continue
            head = p.read_bytes()[:3]
            if not (head == b"ID3" or head[0] == 0xFF):
                errs.append(f"audio not MP3: {f}")
            m = manifest.get(f)
            if not m:
                errs.append(f"audio not in manifest: {f}")
            else:
                mm = re.match(r"audio/test_(\d+)/(?:L_(router|lower|upper)_)?", f)
                h = clip_hash(aidx.get(f, {}).get("engine", "kokoro"), m, clip_speed(m["kind"], int(mm.group(1)), mm.group(2)))
                if aidx.get(f, {}).get("hash") != h:
                    errs.append(f"audio out of date with transcript: {f}")
            totals["audio"] += 1
            totals["audio_seconds"] += audio_secs.get(f, 0)
        res["tests"][n] = errs
        if errs: bad_tests.append(n)
    check("every test has the full 2026 structure, keys, explanations, samples and up-to-date audio", not bad_tests,
          "; ".join(f"test {n}: {', '.join(res['tests'][n][:4])}{' ...' if len(res['tests'][n]) > 4 else ''}" for n in bad_tests[:8]))
    # app integrity
    app = ROOT / "app"
    missing = []
    for js in (app / "js").glob("*.js"):
        for imp in re.findall(r"from '\./([\w-]+\.js)'", js.read_text(encoding="utf-8")):
            if not (app / "js" / imp).exists(): missing.append(f"{js.name} -> {imp}")
    html = (app / "index.html").read_text(encoding="utf-8")
    for ref in re.findall(r'(?:href|src)="([^"#:]+)"', html):
        if not (app / ref).exists(): missing.append("index.html -> " + ref)
    check("no missing app files or broken imports", not missing, ", ".join(missing))
    for f in ("data/vocabulary/core.json", "data/vocabulary/test_words.json", "data/rubrics/rubrics.json", "server/ToeflServer.exe", "START_TOEFL.bat", "README.txt"):
        p = ROOT / f
        ok = p.exists() and p.stat().st_size > 100
        if ok and f.endswith(".json"):
            try: json.loads(p.read_text(encoding="utf-8"))
            except Exception: ok = False
        check(f"file present and valid: {f}", ok)
    core = json.loads((ROOT / "data/vocabulary/core.json").read_text(encoding="utf-8"))
    tw = json.loads((ROOT / "data/vocabulary/test_words.json").read_text(encoding="utf-8"))
    totals["vocab_core"] = len(core); totals["vocab_test_words"] = len(tw)
    res["totals"] = totals
    print("\nTOTALS", json.dumps({**totals, "audio_minutes": round(totals["audio_seconds"] / 60, 1)}, indent=1))
    (ROOT / "reports").mkdir(exist_ok=True)
    (ROOT / "reports" / "qa_static.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    return 0 if all(c["ok"] for c in res["checks"]) else 1


if __name__ == "__main__":
    sys.exit(main())
