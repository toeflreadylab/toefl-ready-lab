#!/usr/bin/env python3
"""End-to-end test: drives the real application in headless Microsoft Edge.

    python tools/e2e_test.py --test 1 --mode exam --form adaptive --accuracy 0.8

What it does
  * starts the bundled server (server/ToeflServer.exe) if it is not running;
  * launches headless Edge with a fake microphone (Chromium test device: a tone);
  * plays audio 16x faster (only inside this test) so Listening does not take 29 minutes;
  * opens the app, starts the chosen test and answers every screen like a candidate:
    multiple choice and Complete-the-Words with the given accuracy, Build a Sentence in the
    correct order, a real email and discussion post, and spoken answers via the fake microphone;
  * checks the result page, then recomputes Reading/Listening/Writing-build scores
    independently in Python from the saved attempt and the answer key and compares them;
  * checks persistence by reloading the app and finding the attempt in History;
  * saves screenshots in reports/e2e/.
Needs the build venv (websocket-client). Not needed by the finished application.
"""
import argparse
import base64
import json
import random
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import websocket

import os

ROOT = Path(__file__).resolve().parent.parent
# Optional overrides (used to make demo data in a separate folder without touching the user's progress):
#   TOEFL_PORT, TOEFL_SERVER_ROOT (folder the server stores progress in), TOEFL_E2E_OUT (screenshot folder)
OUT = Path(os.environ.get("TOEFL_E2E_OUT", ROOT / "reports" / "e2e"))
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
PORT = int(os.environ.get("TOEFL_PORT", 8765))
SERVER_ROOT = Path(os.environ.get("TOEFL_SERVER_ROOT", ROOT))

DRIVER_JS = r"""
window.__drive = (() => {
  const rnd = (() => { let s = SEED; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; })();
  const st = { data: null, log: [] };
  const $ = (q) => document.querySelector(q);
  const $$ = (q) => [...document.querySelectorAll(q)];
  const vis = (el) => el && el.offsetParent !== null;
  async function load(n) {
    const d = (f) => fetch(`/data/tests/test_${String(n).padStart(3, '0')}/${f}.json`).then((r) => r.json());
    const [reading, listening, writing, answers] = await Promise.all([d('reading'), d('listening'), d('writing'), d('answers')]);
    const byOpts = {}, ctw = {};
    for (const sec of [reading, listening]) for (const m of ['router', 'lower', 'upper']) for (const s of sec[m]) {
      if (s.type === 'ctw') ctw[s.segments.filter((x) => x.b).map((x) => x.pre).join('|')] = s;
      else for (const q of s.questions) byOpts[q.opts.join('|')] = q.id;
    }
    const build = {}; writing.build.forEach((b) => { build[b.prompt] = b.id; });
    st.data = { answers, byOpts, ctw, build };
  }
  function clickPrimaryModal() { const b = $('.modal .actions .btn.primary'); if (b) { b.click(); return true; } return false; }
  function step() {
    if ($('.modal-back')) {
      const t = $('.modal').innerText;
      if (/Something went wrong/.test(t)) return 'ERROR: ' + t.slice(0, 300);
      clickPrimaryModal() || $('.modal .actions .btn').click(); return 'modal';
    }
    const ex = $('#exam');
    if (!ex || ex.hidden) return 'outside:' + location.hash;
    const A = st.data.answers;
    // directions / mic check
    const dirBtn = $('.directions .btn.primary');
    if (dirBtn) { dirBtn.click(); return 'directions'; }
    const micCont = $$('.rec-stage button').find((b) => /Microphone works/.test(b.textContent));
    if (micCont) {
      if (!micCont.disabled) { micCont.click(); return 'mic ok'; }
      const rec = $$('.rec-stage button').find((b) => /Record a test/.test(b.textContent));
      if (rec && !rec.disabled && !st.recording) { st.recording = Date.now(); rec.click(); return 'mic test'; }
      if (st.recording && Date.now() - st.recording > 9000) { st.recording = 0; const skip = $$('.rec-stage button').find((b) => /without a microphone/.test(b.textContent)); skip.click(); return 'mic skipped'; }
      return 'mic wait';
    }
    if ($('.listen-stage')) {
      const play = $$('.listen-stage button').find((b) => /Play recording/.test(b.textContent)); if (play) play.click();
      const cont = $$('.exam-foot .btn.primary').find((b) => !b.hidden && /Continue/.test(b.textContent)); if (cont && vis(cont)) cont.click();
      return 'listening';
    }
    if ($('.rec-ring')) return 'recording';
    // Complete the words
    const inputs = $$('.ctw input');
    if (inputs.length && !inputs[0].disabled) {
      const pres = $$('.ctw .gap .pre').map((x) => x.textContent).join('|');
      const set = st.data.ctw[pres];
      if (!set) return 'ERROR: ctw set not found';
      set.blanks.forEach((b, i) => {
        if (inputs[i].value) return;
        const seg = set.segments.find((x) => x.b === b);
        const word = A[b].answer;
        let v = word.slice(seg.pre.length);
        if (rnd() > ACC) v = v.split('').reverse().join('') + 'x';
        inputs[i].value = v.slice(0, seg.n); inputs[i].dispatchEvent(new Event('input', { bubbles: true }));
      });
      return next('ctw');
    }
    // multiple choice
    const opts = $$('.opts .opt');
    if (opts.length === 4 && !$('.bas-line')) {
      const key = opts.map((o) => o.querySelector('span:last-child').textContent).join('|');
      const id = st.data.byOpts[key];
      if (!id) return 'ERROR: question not found';
      if (!opts.some((o) => o.getAttribute('aria-checked') === 'true')) {
        const right = A[id].answer;
        const pick = rnd() < ACC ? right : (right + 1 + Math.floor(rnd() * 3)) % 4;
        opts[pick].click();
        return 'answered ' + id;
      }
      return next('mcq');
    }
    // build a sentence
    if ($('.bas-line')) {
      const prompt = $('.bas-prompt div').textContent;
      const id = st.data.build[prompt];
      if (!id) return 'ERROR: build item not found';
      const want = A[id].answer;
      const placed = $$('.bas-line .slot .tile').map((t) => t.textContent);
      if (placed.length < want.length) {
        const nextWord = want[placed.length];
        const tile = $$('.tile-bank .tile').find((t) => t.textContent === nextWord);
        if (!tile) return 'ERROR: tile missing ' + nextWord;
        tile.click(); return 'tile';
      }
      return next('build');
    }
    // essays
    const ta = $('.write-box textarea');
    if (ta) {
      if (!ta.value) {
        ta.value = /Email/.test($('.exam-top .sub').textContent) ? EMAIL : POST;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return 'typed';
      }
      $$('.exam-foot .btn.primary')[0].click(); return 'submit essay';
    }
    return 'unknown screen: ' + ($('.exam-top .sub') || {}).textContent;
  }
  function next(what) {
    const b = $$('.exam-foot .btn.primary').find((x) => !x.disabled);
    if (b) { b.click(); return what + ' -> ' + b.textContent; }
    return what + ' (no next)';
  }
  return { load, step, st };
})();
"""

EMAIL_TEXT = ("Dear Professor,\n\nI am writing because I missed the lab session last Tuesday. I had a medical appointment "
              "that I could not move, and I am sorry for any trouble this causes.\n\nCould you tell me whether it is possible "
              "to make up the work? For example, I could join another section or come to your office hours.\n\n"
              "I am available on Wednesday afternoon and on Friday morning. Thank you for your understanding.\n\nSincerely,\nAlex")
POST_TEXT = ("In my view, this is a good idea, although I understand why some students disagree. Tomas makes a fair point that "
             "people should not be forced to help others. However, many teenagers would never try something new without a "
             "small push. For example, when I was in high school, I volunteered at a library because it was required, and I "
             "discovered that I enjoy teaching children. As a result, I continued after the requirement ended. If schools make "
             "the program flexible, students can choose activities that fit their schedules. Overall, I believe the benefits "
             "are greater than the problems.")


class CDP:
    def __init__(self, ws_url):
        self.ws = websocket.create_connection(ws_url, timeout=60, suppress_origin=True)
        self.i = 0

    def call(self, method, **params):
        self.i += 1
        my = self.i
        self.ws.send(json.dumps({"id": my, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == my:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})

    def js(self, expr, await_promise=True):
        r = self.call("Runtime.evaluate", expression=expr, awaitPromise=await_promise, returnByValue=True)
        if "exceptionDetails" in r:
            raise RuntimeError("JS error: " + json.dumps(r["exceptionDetails"])[:600])
        return r.get("result", {}).get("value")

    def shot(self, name):
        OUT.mkdir(parents=True, exist_ok=True)
        data = self.call("Page.captureScreenshot", format="png")["data"]
        p = OUT / f"{name}.png"
        p.write_bytes(base64.b64decode(data))
        return p


def ensure_server():
    try:
        with urllib.request.urlopen(f"http://localhost:{PORT}/api/ping", timeout=2) as r:
            return "toefl-prep" in r.read().decode()
    except Exception:
        subprocess.Popen([str(ROOT / "server" / "ToeflServer.exe"), "--root", str(SERVER_ROOT), "--port", str(PORT), "--no-browser"],
                         creationflags=subprocess.CREATE_NO_WINDOW)
        time.sleep(2)
        return True


def start_edge(profile):
    args = [EDGE, "--headless=new", f"--remote-debugging-port=9333", f"--user-data-dir={profile}", "--no-first-run",
            "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required",
            "--window-size=1366,900", "--mute-audio", "about:blank"]
    proc = subprocess.Popen(args)
    for _ in range(50):
        try:
            with urllib.request.urlopen("http://localhost:9333/json/list", timeout=1) as r:
                pages = [p for p in json.loads(r.read()) if p["type"] == "page"]
                if pages:
                    return proc, pages[0]["webSocketDebuggerUrl"]
        except Exception:
            time.sleep(0.3)
    raise RuntimeError("Edge did not start")


def expected_objective(attempt, section, test_dir, answers):
    """Independent re-implementation of the scoring rules for Reading/Listening."""
    data = json.loads((test_dir / f"{section}.json").read_text(encoding="utf-8"))
    path = attempt["path"][section]
    total = correct = 0
    weighted = 0.0
    for module in ("router", path):
        for s in data[module]:
            ids = [seg["b"] for seg in s["segments"] if "b" in seg] if s["type"] == "ctw" else [q["id"] for q in s["questions"]]
            for i in ids:
                total += 1
                resp = attempt["responses"].get(i)
                k = answers[i]
                if s["type"] == "ctw":
                    seg = next(x for x in s["segments"] if x.get("b") == i)
                    ok = resp is not None and (seg["pre"] + str(resp)).lower() in [w.lower() for w in [k["answer"]] + k.get("alt", [])]
                else:
                    ok = resp == k["answer"]
                if ok:
                    correct += 1
                    weighted += 0.75 if module == "lower" else 1
    return total, correct, weighted


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", type=int, default=1)
    ap.add_argument("--mode", default="exam")
    ap.add_argument("--form", default="adaptive")
    ap.add_argument("--accuracy", type=float, default=0.8)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--timeout", type=int, default=1500)
    args = ap.parse_args()
    ensure_server()
    profile = Path(__import__("tempfile").mkdtemp(prefix="toefl_e2e_"))
    proc, ws = start_edge(profile)
    results = {"test": args.test, "mode": args.mode, "form": args.form, "checks": []}
    def check(name, ok, detail=""):
        results["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""), flush=True)
    try:
        c = CDP(ws)
        c.call("Page.enable"); c.call("Runtime.enable")
        c.call("Emulation.setDeviceMetricsOverride", width=1366, height=900, deviceScaleFactor=1, mobile=False)
        speed = "HTMLMediaElement.prototype._play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function(){ this.playbackRate = 16; return this._play(); };"
        drv = (DRIVER_JS.replace("SEED", str(args.seed)).replace("ACC", str(args.accuracy))
               .replace("EMAIL", json.dumps(EMAIL_TEXT)).replace("POST", json.dumps(POST_TEXT)))
        c.call("Page.addScriptToEvaluateOnNewDocument", source=speed + drv)
        c.call("Page.navigate", url=f"http://localhost:{PORT}/app/index.html")
        time.sleep(3)
        check("app boots", c.js("!!document.querySelector('#app:not([hidden]) .sidebar .brand')"))
        check("folder storage active", c.js("document.querySelector('.sidebar-foot').textContent.includes('saved in this folder')"))
        c.shot("01_dashboard")
        for page in ["tests", "mock", "reading", "listening", "writing", "speaking", "vocab", "vocab/review", "analytics", "history", "settings"]:
            c.js(f"location.hash = '#/{page}'"); time.sleep(1.2)
            err = c.js("(document.querySelector('.note.bad') || {}).textContent || ''")
            check(f"page #{page} renders", not err and c.js("document.querySelector('#main h1') !== null"), err[:120])
            c.shot("02_page_" + page.replace("/", "_"))
        c.js("location.hash = '#/tests'"); time.sleep(1)
        c.js(f"__drive.load({args.test})")
        # start the test through the real start dialog
        c.js(f"[...document.querySelectorAll('tbody tr')].find(tr => tr.firstChild.textContent === '{args.test}').querySelector('button').click()")
        time.sleep(1)
        c.js(f"[...document.querySelectorAll('.modal .seg button')].find(b => b.textContent.toLowerCase().startsWith('{args.mode}')).click()")
        c.js(f"[...document.querySelectorAll('.modal .seg button')].find(b => b.textContent.toLowerCase().startsWith('{args.form}')).click()")
        c.shot("03_start_dialog")
        c.js("document.querySelector('.modal .actions .btn.primary').click()")
        time.sleep(1.5)
        t0 = time.time()
        last, shots, n = "", set(), 0
        timer_seen = False
        while time.time() - t0 < args.timeout:
            status = c.js("__drive.step()")
            n += 1
            if status and status.startswith("ERROR"):
                c.shot("99_error"); check("exam flow", False, status); break
            if status and status.startswith("outside:#/review/"):
                check("exam flow reaches the score report", True, f"{n} steps, {int(time.time() - t0)} s"); break
            sub = c.js("(document.querySelector('.exam-top .sub')||{}).textContent || ''") or ""
            tag = sub.split("·")[1].strip() if "·" in sub else status.split(" ")[0]
            if tag not in shots and len(shots) < 30:
                shots.add(tag); c.shot(f"10_exam_{len(shots):02d}_" + "".join(ch if ch.isalnum() else "_" for ch in tag)[:40])
            if not timer_seen and c.js("(() => { const t = document.querySelector('.timer'); return t && !t.hidden && /\\d\\d:\\d\\d/.test(t.textContent); })()"):
                timer_seen = True
            if status != last:
                last = status
            time.sleep(0.25 if status in ("listening", "recording", "mic wait") else 0.12)
        else:
            c.shot("99_timeout"); check("exam flow", False, "timeout: " + last)
        check("countdown timer visible during the exam", timer_seen)
        time.sleep(2)
        c.shot("20_score_report")
        attempt_id = c.js("location.hash.split('/')[2]")
        if attempt_id:
            for tab in ["reading", "listening", "writing", "speaking"]:
                c.js(f"location.hash = '#/review/{attempt_id}/{tab}'"); time.sleep(1.5)
                err = c.js("(document.querySelector('.note.bad') || {}).textContent || ''")
                check(f"review tab {tab} renders", not err and c.js("document.querySelector('.tabs') !== null"), err[:150])
                c.shot(f"21_review_{tab}")
            attempt = c.js(f"fetch('/api/store/att_{attempt_id}', {{headers: {{'X-TOEFL-App': '1'}}}}).then(r => r.json())")
            answers = json.loads((ROOT / "data" / "tests" / f"test_{args.test:03d}" / "answers.json").read_text(encoding="utf-8"))
            tdir = ROOT / "data" / "tests" / f"test_{args.test:03d}"
            for sec in ("reading", "listening"):
                tot, cor, w = expected_objective(attempt, sec, tdir, answers)
                app = attempt["scored"]["objective"][sec]
                check(f"{sec}: item count matches official total", tot == (50 if sec == "reading" else 47), f"{tot}")
                check(f"{sec}: app score equals independent recomputation", app["total"] == tot and app["correct"] == cor and abs(app["weighted"] - w) < 1e-9,
                      f"app {app['correct']}/{app['total']} path={app['path']} band={app['band']}; expected {cor}/{tot}")
            b = attempt["scored"]["writing"]["result"]
            check("writing: build-a-sentence all correct (answered in key order)", b["build"] == 10, f"{b['build']}/10")
            check("writing: email and discussion received rubric estimates", b["email"] > 0 and b["discussion"] > 0, f"email {b['email']} discussion {b['discussion']}")
            sp = attempt["scored"]["speaking"]
            check("speaking: 11 items scored", len(sp["items"]) == 11, str(len(sp["items"])))
            check("speaking: recordings saved", len(attempt.get("recordings", {})) == 11, str(len(attempt.get("recordings", {}))))
            check("overall band computed", attempt["scored"]["overall"] is not None, str(attempt["scored"]["overall"]))
            results["attempt"] = {"bands": attempt["scored"]["bands"], "overall": attempt["scored"]["overall"], "path": attempt["path"]}
            # persistence across reload
            c.call("Page.reload"); time.sleep(3)
            c.js("location.hash = '#/history'"); time.sleep(1.5)
            check("attempt persists after reload (history)", c.js(f"!!document.querySelector('a[href=\"#/review/{attempt_id}\"]')"))
            c.js("location.hash = '#/analytics'"); time.sleep(1.5); c.shot("30_analytics_after")
            c.js("location.hash = '#/'"); time.sleep(1.5); c.shot("31_dashboard_after")
            rec = c.js("fetch('/api/recordings', {headers: {'X-TOEFL-App': '1'}}).then(r => r.json())")
            if rec:
                with urllib.request.urlopen(f"http://localhost:{PORT}/recordings/{rec[0]['name']}") as r:
                    check("a recording can be played back from the server", r.status == 200 and len(r.read()) > 1000)
        errs = c.js("window.__errs || []")
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
    ok = all(x["ok"] for x in results["checks"])
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"e2e_test{args.test:03d}_{args.mode}_{args.form}.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"\n{sum(x['ok'] for x in results['checks'])}/{len(results['checks'])} checks passed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
