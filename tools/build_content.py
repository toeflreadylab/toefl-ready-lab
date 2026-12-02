#!/usr/bin/env python3
"""Validate content_source/test_NNN/*.json and compile it into data/tests/test_NNN/.

Usage:
    python tools/build_content.py              # validate + build every test found
    python tools/build_content.py 1 5 12       # only these test numbers
    python tools/build_content.py --check      # validate only, write nothing

Outputs (per test):  data/tests/test_NNN/{meta,reading,listening,writing,speaking,answers}.json
Global outputs:      data/index.json, data/vocabulary/test_words.json,
                     tools/audio_manifest.json, reports/content_validation.json

Content files never contain answers, transcripts or model responses; those live only in
answers.json, which the app loads after submission (or in Study Mode).
Standard library only.
"""
import hashlib
import json
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "content_source"
OUT = ROOT / "data" / "tests"

TIERS = ["intermediate", "upper_intermediate", "advanced", "very_advanced"]
SKILLS = {"main_idea", "detail", "vocabulary", "inference", "purpose", "relationship",
          "function", "attitude", "prediction"}
VOICES = {"us_f1", "us_f2", "us_m1", "us_m2", "uk_f1", "uk_m1", "au_f1", "au_m1"}
DAILY_FORMATS = {"email", "notice", "text_messages", "schedule", "advertisement", "social_post",
                 "memo", "webpage", "receipt", "instructions", "menu", "flyer"}

READING_SHAPE = {
    "router": [("ctw", None), ("ctw", None), ("daily", 2), ("daily", 3), ("academic", 5), ("academic", 5)],
    "lower": [("ctw", None), ("daily", 2), ("daily", 3)],
    "upper": [("ctw", None), ("academic", 5)],
}
LISTENING_SHAPE = {
    "router": [("lcr", 11), ("conversation", 3), ("announcement", 3), ("talk", 2)],
    "lower": [("lcr", 8), ("conversation", 2), ("announcement", 2)],
    "upper": [("lcr", 4), ("conversation", 2), ("talk", 2)],
}
Q_PER = {"conversation": 2, "announcement": 2, "talk": 4}


def tier_for(n):
    return TIERS[0] if n <= 10 else TIERS[1] if n <= 25 else TIERS[2] if n <= 40 else TIERS[3]


def wc(text):
    return len(re.findall(r"[A-Za-z0-9][A-Za-z0-9'’\-]*", text or ""))


class Report:
    def __init__(self, n):
        self.n = n
        self.errors = []
        self.warnings = []

    def err(self, where, msg):
        self.errors.append(f"{where}: {msg}")

    def warn(self, where, msg):
        self.warnings.append(f"{where}: {msg}")

    def rng(self, where, label, value, lo, hi, hard=0.25):
        """Warn when outside [lo, hi]; error when outside by more than `hard` fraction."""
        if lo <= value <= hi:
            return
        if value < lo * (1 - hard) or value > hi * (1 + hard):
            self.err(where, f"{label} = {value}, required {lo}-{hi}")
        else:
            self.warn(where, f"{label} = {value}, target {lo}-{hi}")


def seeded(*parts):
    h = hashlib.sha256("|".join(str(p) for p in parts).encode("utf-8")).hexdigest()
    return random.Random(int(h[:16], 16))


SPOKEN_BAD = re.compile(r"[\d$%&@#\[\]{}()<>/\\*_=+~^|]")
ABBREV = re.compile(r"\b(Dr|Mr|Mrs|Ms|Prof|St|Rm|vs|etc|e\.g|i\.e|approx|Dept|No)\.")


def check_spoken(rep, where, text):
    if not isinstance(text, str) or not text.strip():
        rep.err(where, "spoken text missing")
        return
    m = SPOKEN_BAD.search(text)
    if m:
        rep.err(where, f"spoken text contains '{m.group(0)}' - spell it out for the voice")
    m = ABBREV.search(text)
    if m:
        rep.err(where, f"spoken text contains abbreviation '{m.group(0)}'")


def compile_mcq(rep, where, q, item_id, test_n, answers, longest_stats):
    """Returns the public question dict and records the key in `answers`."""
    if not isinstance(q, dict):
        rep.err(where, "question is not an object")
        return None
    stem, opts = q.get("q"), q.get("opts")
    if not stem or not isinstance(stem, str):
        rep.err(where, "missing question stem 'q'")
        return None
    if not isinstance(opts, list) or len(opts) != 4 or not all(isinstance(o, str) and o.strip() for o in opts):
        rep.err(where, "needs exactly 4 non-empty options")
        return None
    if len({o.strip().lower() for o in opts}) != 4:
        rep.err(where, "duplicate options")
    skill = q.get("skill")
    if skill not in SKILLS:
        rep.err(where, f"invalid skill '{skill}'")
    why = q.get("why", "")
    if not why or len(why) < 20:
        rep.err(where, "missing or too-short explanation 'why'")
    if re.search(r"\b(option|choice|answer)\s+\(?[A-D1-4]\)?\b", why) or re.search(r"\b(first|second|third|fourth|last) (option|choice)\b", why, re.I):
        rep.err(where, "'why' refers to option letters/positions")
    lens = [len(o) for o in opts]
    longest_stats.append(1 if lens[0] == max(lens) and lens.count(max(lens)) == 1 else 0)
    if lens[0] > 1.8 * (sum(lens[1:]) / 3) and lens[0] > 40:
        rep.warn(where, "correct option is much longer than the distractors")
    order = [0, 1, 2, 3]
    seeded(test_n, item_id).shuffle(order)
    answers[item_id] = {"answer": order.index(0), "why": why, "skill": skill}
    return {"id": item_id, "q": stem, "opts": [opts[i] for i in order], "skill": skill}


BRACKET = re.compile(r"\[([^\[\]]+)\]")


def compile_ctw(rep, where, s, set_id, answers):
    text = s.get("text", "")
    marks = BRACKET.findall(text)
    if len(marks) != 10:
        rep.err(where, f"has {len(marks)} bracketed words, needs exactly 10")
    plain = BRACKET.sub(lambda m: m.group(1), text)
    rep.rng(where, "word count", wc(plain), 60, 90)
    first_sentence = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0]
    if "[" in first_sentence:
        rep.err(where, "first sentence must be complete (no brackets)")
    why = s.get("why", [])
    if not isinstance(why, list) or len(why) != len(marks):
        rep.err(where, f"'why' must list one note per blank ({len(marks)}), found {len(why) if isinstance(why, list) else 'none'}")
        why = (list(why) if isinstance(why, list) else []) + [""] * 10
    alt = s.get("alt", {}) or {}
    segments, pos, blanks = [], 0, []
    for i, m in enumerate(BRACKET.finditer(text), start=1):
        word = m.group(1)
        if not re.fullmatch(r"[A-Za-z]{2,14}", word):
            rep.err(where, f"blank {i} '{word}' must be 2-14 letters, letters only")
            continue
        if m.start() > 0 and text[m.start() - 1].isalpha() or (m.end() < len(text) and text[m.end()].isalpha()):
            rep.err(where, f"blank {i} '{word}': brackets must enclose a whole word")
        keep = max(1, len(word) // 2)
        if m.start() > pos:
            segments.append({"t": text[pos:m.start()]})
        bid = f"{set_id}.{i}"
        segments.append({"b": bid, "pre": word[:keep], "n": len(word) - keep})
        alts = [a for a in alt.get(str(i), []) if isinstance(a, str)]
        for a in alts:
            if not a.lower().startswith(word[:keep].lower()) or len(a) != len(word):
                rep.err(where, f"blank {i}: alternative '{a}' does not fit the visible letters/length")
        blanks.append(bid)
        answers[bid] = {"answer": word, "alt": alts, "why": why[i - 1], "skill": "complete_words"}
        pos = m.end()
    if pos < len(text):
        segments.append({"t": text[pos:]})
    answers[set_id] = {"full_text": plain}
    return {"id": set_id, "type": "ctw", "topic": s.get("topic", ""), "segments": segments, "blanks": blanks}


def build_reading(rep, n, src, answers, stats):
    out = {}
    for module, shape in READING_SHAPE.items():
        sets = src.get(module)
        if not isinstance(sets, list) or len(sets) != len(shape):
            rep.err(f"reading.{module}", f"needs {len(shape)} sets in order {[t for t, _ in shape]}, found {len(sets) if isinstance(sets, list) else 'none'}")
            out[module] = []
            continue
        mod = []
        for idx, (s, (typ, nq)) in enumerate(zip(sets, shape), start=1):
            where = f"reading.{module}[{idx}]"
            set_id = f"R.{module}.{idx}"
            if s.get("type") != typ:
                rep.err(where, f"type is '{s.get('type')}', expected '{typ}'")
                continue
            if not s.get("topic"):
                rep.warn(where, "missing topic")
            if typ == "ctw":
                mod.append(compile_ctw(rep, where, s, set_id, answers))
                continue
            qs = s.get("questions", [])
            if len(qs) != nq:
                rep.err(where, f"has {len(qs)} questions, needs {nq}")
            pub_q = []
            for qi, q in enumerate(qs, start=1):
                pq = compile_mcq(rep, f"{where}.q{qi}", q, f"{set_id}.{qi}", n, answers, stats)
                if pq:
                    pub_q.append(pq)
            if typ == "daily":
                if s.get("format") not in DAILY_FORMATS:
                    rep.err(where, f"invalid format '{s.get('format')}'")
                body = s.get("body", "")
                rep.rng(where, "word count", wc(body), 35, 160)
                mod.append({"id": set_id, "type": "daily", "format": s.get("format"), "topic": s.get("topic", ""),
                            "title": s.get("title", ""), "body": body, "questions": pub_q})
            else:
                text = s.get("text", "")
                rep.rng(where, "word count", wc(text), 175, 230)
                skills = {q.get("skill") for q in qs if isinstance(q, dict)}
                if len(skills) < 4:
                    rep.warn(where, f"only {len(skills)} distinct skills (need 4+)")
                if "vocabulary" not in skills:
                    rep.err(where, "needs one vocabulary question")
                if "inference" not in skills:
                    rep.err(where, "needs at least one inference question")
                for q in qs:
                    if isinstance(q, dict) and q.get("skill") == "vocabulary":
                        m = re.search(r'[“"]([^”"]+)[”"]', q.get("q", ""))
                        if not m or m.group(1) not in text:
                            rep.err(where, "vocabulary question must quote a word that appears verbatim in the passage")
                mod.append({"id": set_id, "type": "academic", "topic": s.get("topic", ""), "title": s.get("title", ""),
                            "text": text, "questions": pub_q})
        out[module] = mod
    daily_formats = [s.get("format") for m in src.values() if isinstance(m, list) for s in m if isinstance(s, dict) and s.get("type") == "daily"]
    if daily_formats.count("email") > 2:
        rep.warn("reading", "more than two daily-life sets use the 'email' format")
    return out


def build_listening(rep, n, src, answers, stats, manifest):
    out = {}
    tdir = f"audio/test_{n:03d}"
    for module, shape in LISTENING_SHAPE.items():
        sets = src.get(module)
        need = sum(c for _, c in shape)
        if not isinstance(sets, list) or len(sets) != need:
            rep.err(f"listening.{module}", f"needs {need} sets ({shape}), found {len(sets) if isinstance(sets, list) else 'none'}")
            out[module] = []
            continue
        expected = [t for t, c in shape for _ in range(c)]
        mod = []
        for idx, (s, typ) in enumerate(zip(sets, expected), start=1):
            where = f"listening.{module}[{idx}]"
            set_id = f"L.{module}.{idx}"
            if s.get("type") != typ:
                rep.err(where, f"type is '{s.get('type')}', expected '{typ}'")
                continue
            audio = f"{tdir}/L_{module}_{idx:02d}.mp3"
            if typ == "lcr":
                check_spoken(rep, where, s.get("text"))
                if s.get("voice") not in VOICES:
                    rep.err(where, f"invalid voice '{s.get('voice')}'")
                rep.rng(where, "utterance words", wc(s.get("text", "")), 4, 20)
                pq = compile_mcq(rep, where, {"q": "Choose the best response.", "opts": s.get("opts"),
                                              "skill": s.get("skill"), "why": s.get("why", "")},
                                 f"{set_id}.1", n, answers, stats)
                answers[set_id] = {"transcript": [{"voice": s.get("voice"), "text": s.get("text")}]}
                manifest.append({"file": audio, "kind": "lcr", "segments": [{"voice": s.get("voice"), "text": s.get("text")}]})
                mod.append({"id": set_id, "type": "lcr", "topic": s.get("topic", ""), "audio": audio,
                            "questions": [pq] if pq else []})
                continue
            if typ == "conversation":
                turns = s.get("turns", [])
                voices = [t.get("voice") for t in turns if isinstance(t, dict)]
                for v in set(voices):
                    if v not in VOICES:
                        rep.err(where, f"invalid voice '{v}'")
                if len(set(voices)) != 2:
                    rep.err(where, f"conversation must have exactly 2 voices, found {len(set(voices))}")
                if not 6 <= len(turns) <= 14:
                    rep.err(where, f"{len(turns)} turns, need 8-12")
                for ti, t in enumerate(turns, start=1):
                    check_spoken(rep, f"{where}.turn{ti}", t.get("text"))
                total = " ".join(t.get("text", "") for t in turns)
                rep.rng(where, "word count", wc(total), 85, 160)
                segs = [{"voice": t.get("voice"), "text": t.get("text")} for t in turns]
            else:
                check_spoken(rep, where, s.get("text"))
                if s.get("voice") not in VOICES:
                    rep.err(where, f"invalid voice '{s.get('voice')}'")
                if typ == "announcement":
                    rep.rng(where, "word count", wc(s.get("text", "")), 65, 125)
                else:
                    rep.rng(where, "word count", wc(s.get("text", "")), 185, 260)
                segs = [{"voice": s.get("voice"), "text": s.get("text")}]
            if not s.get("context"):
                rep.err(where, "missing context line")
            qs = s.get("questions", [])
            if len(qs) != Q_PER[typ]:
                rep.err(where, f"has {len(qs)} questions, needs {Q_PER[typ]}")
            pub_q = []
            for qi, q in enumerate(qs, start=1):
                pq = compile_mcq(rep, f"{where}.q{qi}", q, f"{set_id}.{qi}", n, answers, stats)
                if pq:
                    pub_q.append(pq)
            if typ == "talk" and len({q.get("skill") for q in qs if isinstance(q, dict)}) < 3:
                rep.warn(where, "talk questions should use 3+ distinct skills")
            answers[set_id] = {"transcript": segs, "title": s.get("title", "")}
            manifest.append({"file": audio, "kind": typ, "segments": segs})
            mod.append({"id": set_id, "type": typ, "topic": s.get("topic", ""), "context": s.get("context", ""),
                        "audio": audio, "speakers": sorted(set(x["voice"] for x in segs if x.get("voice"))),
                        "questions": pub_q})
        out[module] = mod
    used = {seg["voice"] for m in manifest if m["file"].startswith(tdir + "/L_") for seg in m["segments"] if seg.get("voice")}
    if not any(v.startswith("uk_") for v in used):
        rep.warn("listening", "no UK voice used")
    if not any(v.startswith("au_") for v in used):
        rep.warn("listening", "no Australian voice used")
    return out


def join_sentence(pre, chunks, post):
    parts = [p for p in ([pre] if pre else []) + list(chunks) if p]
    s = " ".join(parts)
    if post:
        s = s + post if re.match(r"^[.,?!;:]", post) else s + " " + post
    return s


def build_writing(rep, n, src, answers):
    out = {"build": []}
    items = src.get("build", [])
    if len(items) != 10:
        rep.err("writing.build", f"has {len(items)} items, needs 10")
    extras = 0
    for i, it in enumerate(items, start=1):
        where = f"writing.build[{i}]"
        iid = f"W.build.{i}"
        chunks = it.get("chunks", [])
        if not 4 <= len(chunks) <= 8:
            rep.err(where, f"{len(chunks)} chunks, need 4-8")
        if any(wc(c) > 4 for c in chunks):
            rep.warn(where, "a chunk has more than 3 words")
        built = join_sentence(it.get("pre", ""), chunks, it.get("post", ""))
        if built != it.get("sentence"):
            rep.err(where, f"pre+chunks+post gives '{built}' but sentence is '{it.get('sentence')}'")
        if not it.get("post") or not re.search(r"[.?!]$", it.get("post", "")):
            rep.err(where, "'post' must end with final punctuation")
        if not it.get("prompt"):
            rep.err(where, "missing prompt")
        if not it.get("why") or not it.get("focus"):
            rep.err(where, "missing 'why' or 'focus'")
        extra = it.get("extra", []) or []
        if len(extra) > 1:
            rep.err(where, "at most one extra tile")
        extras += len(extra)
        alts = it.get("alt", []) or []
        for a in alts:
            if sorted(a) != sorted(chunks):
                rep.err(where, "an 'alt' order does not use the same tiles")
        tiles = list(chunks) + list(extra)
        seeded(n, iid).shuffle(tiles)
        if tiles[:len(chunks)] == list(chunks) and len(chunks) > 1:
            tiles = tiles[1:] + tiles[:1]
        out["build"].append({"id": iid, "prompt": it.get("prompt", ""), "pre": it.get("pre", ""),
                             "post": it.get("post", ""), "slots": len(chunks), "tiles": tiles})
        answers[iid] = {"answer": list(chunks), "alt": alts, "sentence": it.get("sentence", ""),
                        "focus": it.get("focus", ""), "why": it.get("why", ""), "skill": "build_sentence"}
    if not 2 <= extras <= 5:
        rep.warn("writing.build", f"{extras} items use an extra tile (target about 3)")

    em = src.get("email", {})
    where = "writing.email"
    if len(em.get("bullets", [])) != 3:
        rep.err(where, "needs exactly 3 bullets")
    kw = em.get("keywords", [])
    if len(kw) != 3 or not all(isinstance(k, list) and len(k) >= 4 for k in kw):
        rep.err(where, "needs 3 keyword lists (one per bullet, 4+ entries each)")
    if em.get("register") not in {"formal", "semi-formal", "informal"}:
        rep.err(where, "invalid register")
    rep.rng(where, "sample words", wc(em.get("sample", "")), 105, 165)
    for f in ("scenario", "to", "why_effective", "phrases", "pitfalls"):
        if not em.get(f):
            rep.err(where, f"missing '{f}'")
    out["email"] = {"id": "W.email", "scenario": em.get("scenario", ""), "to": em.get("to", ""),
                    "subject_hint": em.get("subject_hint", ""), "bullets": em.get("bullets", []),
                    "register": em.get("register", ""), "seconds": 420}
    answers["W.email"] = {k: em.get(k) for k in ("sample", "why_effective", "phrases", "pitfalls", "keywords", "register")}

    d = src.get("discussion", {})
    where = "writing.discussion"
    rep.rng(where, "professor post words", wc(d.get("prof_post", "")), 45, 100)
    studs = d.get("students", [])
    if len(studs) != 2:
        rep.err(where, "needs exactly 2 student posts")
    for st in studs:
        rep.rng(where, f"student post ({st.get('name')}) words", wc(st.get("post", "")), 35, 80)
    rep.rng(where, "sample words", wc(d.get("sample", "")), 115, 175)
    if studs and not any(st.get("name", "~") in d.get("sample", "") for st in studs):
        rep.warn(where, "sample does not refer to a classmate by name")
    for f in ("course", "professor", "keywords", "why_effective", "vocab", "structure_tip", "pitfalls"):
        if not d.get(f):
            rep.err(where, f"missing '{f}'")
    out["discussion"] = {"id": "W.discussion", "course": d.get("course", ""), "professor": d.get("professor", ""),
                         "prof_post": d.get("prof_post", ""), "students": studs, "seconds": 600}
    answers["W.discussion"] = {k: d.get(k) for k in ("sample", "why_effective", "vocab", "structure_tip", "pitfalls", "keywords")}
    return out


def build_speaking(rep, n, src, answers, manifest):
    tdir = f"audio/test_{n:03d}"
    rp = src.get("repeat", {})
    sents = rp.get("sentences", [])
    if len(sents) != 7:
        rep.err("speaking.repeat", f"has {len(sents)} sentences, needs 7")
    if rp.get("voice") not in VOICES:
        rep.err("speaking.repeat", "invalid voice")
    if not rp.get("context"):
        rep.err("speaking.repeat", "missing context")
    lens = [wc(s) for s in sents]
    if lens and (lens[0] > 8 or lens[-1] < 13 or lens[-1] > 22):
        rep.warn("speaking.repeat", f"sentence lengths {lens} should rise from about 5 to 15-20 words")
    if any(lens[i] > lens[i + 1] + 2 for i in range(len(lens) - 1)):
        rep.warn("speaking.repeat", f"sentence lengths {lens} should increase steadily")
    out_r = {"context": rp.get("context", ""), "items": []}
    for i, s in enumerate(sents, start=1):
        check_spoken(rep, f"speaking.repeat[{i}]", s)
        iid = f"S.repeat.{i}"
        audio = f"{tdir}/S_repeat_{i:02d}.mp3"
        manifest.append({"file": audio, "kind": "repeat", "segments": [{"voice": rp.get("voice"), "text": s}]})
        out_r["items"].append({"id": iid, "audio": audio, "words": wc(s),
                               "seconds": max(8, min(15, round(wc(s) * 0.55 + 5)))})
        answers[iid] = {"text": s, "skill": "listen_repeat"}

    iv = src.get("interview", {})
    qs = iv.get("questions", [])
    if len(qs) != 4:
        rep.err("speaking.interview", f"has {len(qs)} questions, needs 4")
    if iv.get("voice") not in VOICES:
        rep.err("speaking.interview", "invalid voice")
    if not iv.get("topic") or not iv.get("intro"):
        rep.err("speaking.interview", "missing topic or intro")
    check_spoken(rep, "speaking.interview.intro", iv.get("intro"))
    intro_audio = f"{tdir}/S_interview_intro.mp3"
    manifest.append({"file": intro_audio, "kind": "interview_intro", "segments": [{"voice": iv.get("voice"), "text": iv.get("intro")}]})
    out_i = {"topic": iv.get("topic", ""), "intro_audio": intro_audio, "items": []}
    answers["S.interview"] = {"intro": iv.get("intro", ""), "topic": iv.get("topic", "")}
    for i, q in enumerate(qs, start=1):
        where = f"speaking.interview[{i}]"
        check_spoken(rep, where, q.get("q"))
        rep.rng(where, "question words", wc(q.get("q", "")), 10, 40)
        rep.rng(where, "model words", wc(q.get("model", "")), 80, 118)
        rep.rng(where, "stronger words", wc(q.get("stronger", "")), 95, 135)
        if not q.get("tips") or not q.get("function"):
            rep.err(where, "missing tips or function")
        iid = f"S.interview.{i}"
        audio = f"{tdir}/S_interview_{i:02d}.mp3"
        manifest.append({"file": audio, "kind": "interview", "segments": [{"voice": iv.get("voice"), "text": q.get("q")}]})
        out_i["items"].append({"id": iid, "audio": audio, "seconds": 45, "function": q.get("function", "")})
        answers[iid] = {"q": q.get("q", ""), "model": q.get("model", ""), "stronger": q.get("stronger", ""),
                        "tips": q.get("tips", []), "function": q.get("function", ""), "skill": "interview"}
    return {"repeat": out_r, "interview": out_i}


def load(path, rep, name):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        rep.err(name, "file missing")
    except json.JSONDecodeError as e:
        rep.err(name, f"invalid JSON: {e}")
    return None


def build_test(n, write=True):
    rep = Report(n)
    d = SRC / f"test_{n:03d}"
    parts = {name: load(d / f"{name}.json", rep, name) for name in ("meta", "reading", "listening", "writing", "speaking")}
    if any(v is None for v in parts.values()):
        return rep, None, [], []
    answers, manifest, stats = {}, [], []
    meta = parts["meta"]
    if meta.get("number") != n:
        rep.err("meta", f"number is {meta.get('number')}, folder is {n}")
    if meta.get("tier") != tier_for(n):
        rep.err("meta", f"tier must be '{tier_for(n)}'")
    vocab = meta.get("vocab", [])
    if len(vocab) != 12:
        rep.err("meta.vocab", f"has {len(vocab)} entries, needs 12")
    for v in vocab:
        for f in ("word", "pos", "ipa", "def", "example", "syn", "colloc", "fa"):
            if not v.get(f):
                rep.err("meta.vocab", f"'{v.get('word')}' missing '{f}'")
    try:
        reading = build_reading(rep, n, parts["reading"], answers, stats)
        listening = build_listening(rep, n, parts["listening"], answers, stats, manifest)
        writing = build_writing(rep, n, parts["writing"], answers)
        speaking = build_speaking(rep, n, parts["speaking"], answers, manifest)
    except Exception as e:  # malformed structure
        rep.err("structure", f"{type(e).__name__}: {e}")
        return rep, None, [], []
    if stats and sum(stats) / len(stats) > 0.45:
        rep.warn("mcq", f"correct option is the single longest in {round(100 * sum(stats) / len(stats))}% of questions (keep under 45%)")
    all_text = json.dumps(parts, ensure_ascii=False)
    for v in vocab:
        w = (v.get("word") or "").lower()
        stem = w[: max(4, len(w) - 3)]
        if stem and stem not in all_text.lower().replace(json.dumps(vocab, ensure_ascii=False).lower(), ""):
            rep.warn("meta.vocab", f"'{w}' does not appear in this test's texts")
    pub_meta = {"number": n, "id": f"test_{n:03d}", "tier": tier_for(n), "title": meta.get("title", ""),
                "topics": meta.get("topics", []),
                "counts": {"reading": 50, "listening": 47, "writing": 12, "speaking": 11}}
    if write and not rep.errors:
        o = OUT / f"test_{n:03d}"
        o.mkdir(parents=True, exist_ok=True)
        for name, obj in (("meta", pub_meta), ("reading", reading), ("listening", listening),
                          ("writing", writing), ("speaking", speaking), ("answers", answers)):
            (o / f"{name}.json").write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    words = [dict(v, test=n) for v in vocab]
    return rep, pub_meta, manifest, words


def sentences_of(obj, acc):
    if isinstance(obj, str):
        for s in re.split(r"(?<=[.!?])\s+", obj):
            s = re.sub(r"[^a-z ]", "", s.lower()).strip()
            if len(s.split()) >= 6:
                acc.append(s)
    elif isinstance(obj, list):
        for x in obj:
            sentences_of(x, acc)
    elif isinstance(obj, dict):
        is_mcq = "opts" in obj
        for k, x in obj.items():
            # Standard question stems ("What is the passage mainly about?") legitimately recur.
            if is_mcq and k == "q":
                continue
            # Model answers, interviewer openings and labels may legitimately share stock phrases;
            # passages, transcripts, response options, prompts and test sentences may not.
            if k not in ("why", "tips", "pitfalls", "why_effective", "structure_tip", "skill", "context", "intro",
                         "focus", "sample", "model", "stronger", "phrases", "vocab", "scenario", "function", "title"):
                sentences_of(x, acc)


def cross_test_duplicates(numbers):
    seen, dups = {}, []
    for n in numbers:
        acc = []
        for name in ("reading", "listening", "writing", "speaking"):
            p = SRC / f"test_{n:03d}" / f"{name}.json"
            if p.exists():
                try:
                    sentences_of(json.loads(p.read_text(encoding="utf-8-sig")), acc)
                except json.JSONDecodeError:
                    pass
        for s in set(acc):
            if s in seen and seen[s] != n:
                dups.append({"tests": [seen[s], n], "sentence": s})
            seen.setdefault(s, n)
    return dups


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check_only = "--check" in sys.argv
    # A folder counts as a test once writing has started (brief.json alone is only a plan).
    found = sorted(int(p.name[5:]) for p in SRC.glob("test_[0-9][0-9][0-9]")
                   if p.is_dir() and any((p / f"{n}.json").exists() for n in ("meta", "reading", "listening", "writing", "speaking")))
    numbers = [int(a) for a in args] if args else found
    index, manifest, words, report = [], [], [], {"tests": {}, "summary": {}}
    ok = 0
    for n in numbers:
        rep, meta, man, w = build_test(n, write=not check_only)
        report["tests"][f"test_{n:03d}"] = {"errors": rep.errors, "warnings": rep.warnings}
        status = "OK " if not rep.errors else "ERR"
        print(f"[{status}] test_{n:03d}  errors={len(rep.errors)} warnings={len(rep.warnings)}")
        for e in rep.errors:
            print(f"      ERROR  {e}")
        for wmsg in rep.warnings:
            print(f"      warn   {wmsg}")
        if not rep.errors and meta:
            ok += 1
            index.append(meta)
            manifest.extend(man)
            words.extend(w)
    dups = cross_test_duplicates(found)
    report["duplicates"] = dups
    for d in dups:
        print(f"      DUPLICATE sentence in tests {d['tests']}: {d['sentence'][:90]}")
    report["summary"] = {"requested": len(numbers), "built": ok, "duplicate_sentences": len(dups),
                         "audio_files": len(manifest)}
    if not check_only and not args:
        (ROOT / "data").mkdir(exist_ok=True)
        (ROOT / "data" / "index.json").write_text(json.dumps({"tests": index}, ensure_ascii=False, indent=1), encoding="utf-8")
        (ROOT / "data" / "vocabulary").mkdir(parents=True, exist_ok=True)
        (ROOT / "data" / "vocabulary" / "test_words.json").write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
        (ROOT / "tools" / "audio_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
        (ROOT / "reports").mkdir(exist_ok=True)
        (ROOT / "reports" / "content_validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{ok}/{len(numbers)} tests valid; {len(manifest)} audio clips in manifest; {len(dups)} cross-test duplicate sentences")
    return 0 if ok == len(numbers) and not dups else 1


if __name__ == "__main__":
    sys.exit(main())
