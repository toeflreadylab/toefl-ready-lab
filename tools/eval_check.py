#!/usr/bin/env python3
"""Checks that the rule-based Writing evaluator separates weak, adequate and strong responses.
Runs the app's own eval-writing.js inside headless Edge. Build-time QA only."""
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e2e_test import CDP, ensure_server, start_edge, PORT  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

CASES = {
    "email": {
        "weak": "hey prof i miss lab becuz i was sick. what i do now. thx",
        "adequate": ("Dear Professor Alvarez,\n\nI missed the lab last Tuesday because I have a doctor appointment. I am sorry. "
                     "Can I make up the work? I can come another day. I am free on Thursday afternoon.\n\nThank you,\nSam"),
        "strong": None,  # filled with the test's own sample answer
    },
    "discussion": {
        "weak": "I agree with Claire. Volunteering is good. It is good for students. Students should do it.",
        "adequate": ("I think high schools should require community service. Claire says it teaches responsibility and I agree. "
                     "Students learn about their town. For example, I helped at a park when I was in high school and it was fun. "
                     "But schools should not make students do too many hours because some students have jobs. So I think it is a good idea."),
        "strong": None,
    },
}


def main():
    ensure_server()
    proc, ws = start_edge(Path(tempfile.mkdtemp(prefix="toefl_eval_")))
    ok = True
    try:
        c = CDP(ws)
        c.call("Runtime.enable")
        c.call("Page.navigate", url=f"http://localhost:{PORT}/app/index.html")
        time.sleep(3)
        res = c.js("""(async () => {
          const ev = await import('/app/js/eval-writing.js');
          const w = await (await fetch('/data/tests/test_001/writing.json')).json();
          const a = await (await fetch('/data/tests/test_001/answers.json')).json();
          const cases = CASES;
          cases.email.strong = a['W.email'].sample; cases.discussion.strong = a['W.discussion'].sample;
          const out = {};
          for (const [k, c] of Object.entries(cases)) {
            out[k] = {};
            for (const [lvl, text] of Object.entries(c)) {
              const r = k === 'email' ? ev.evaluateEmail(text, w.email, a['W.email'], null) : ev.evaluateDiscussion(text, w.discussion, a['W.discussion'], null);
              out[k][lvl] = { score: r.score, level: r.level, sub: r.subscores, errors: r.corrections.map(x => x.excerpt + ' -> ' + x.fix).slice(0, 6) };
            }
          }
          return out;
        })()""".replace("CASES", json.dumps(CASES)))
        for task, levels in res.items():
            s = {k: v["score"] for k, v in levels.items()}
            good = s["weak"] < s["adequate"] < s["strong"]
            ok &= good
            print(f"{'PASS' if good else 'FAIL'} {task}: weak {s['weak']} < adequate {s['adequate']} < strong {s['strong']}")
            for lvl, v in levels.items():
                print(f"      {lvl:9s} {v['score']} ({v['level']}) {v['sub']}")
                for e in v["errors"]:
                    print(f"                 - {e}")
    finally:
        proc.terminate()
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
