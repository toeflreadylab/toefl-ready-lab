// Exam engine: the full-screen test shell, timers, autosave, and the Reading and Listening
// sections (including the two-stage adaptive routing). Writing and Speaking live in exam-ws.js.
//
// A "session" is the saved state of a test in progress:
//   { id, test, mode: 'exam'|'study', form: 'adaptive'|'fixed', sections: [...], drill: null|{section,type},
//     responses: {itemId: value}, path: {reading, listening}, timers: {key: secondsLeft},
//     pos: {section, stage, page}, done: [sections], recordings: {}, speech: {}, startedAt, updatedAt }
// It is written to the database folder every few seconds and on every answer, so closing the
// window or a power cut loses at most a few seconds.

import { h, mount, clear, fmtTime, modal, confirmDialog, toast, renderLight, SECTION_LABEL, TYPE_LABEL, debounce, uid } from './util.js';
import { saveSession, deleteSession, getSettings } from './store.js';
import { loadTest, loadAnswers, moduleItems, STRUCTURE } from './data.js';
import { route } from './scoring.js';
import { runWriting, runSpeaking } from './exam-ws.js';
import { finalizeSession } from './results.js';

export function newSession({ test, mode, form, sections, drill = null }) {
  return {
    id: uid(), test, mode, form, sections, drill, responses: {}, path: {}, timers: {}, pos: null, done: [],
    recordings: {}, speech: {}, checked: {}, routing: {}, startedAt: Date.now(), updatedAt: Date.now(),
  };
}

class Timer {
  /** countdown when limit=true; counts elapsed time (flexible) otherwise */
  constructor(exam) { this.exam = exam; this.el = exam.timerEl; this.id = null; }
  start(key, seconds, { onExpire, strict }) {
    this.stop();
    const s = this.exam.session;
    this.key = key; this.strict = strict; this.onExpire = onExpire; this.total = seconds;
    if (typeof s.timers[key] !== 'number') s.timers[key] = seconds;
    this.left = s.timers[key];
    this.running = false;
    this.el.hidden = false;
    this.resume();
    this.paint();
  }
  resume() {
    if (this.running || this.key === undefined) return;
    this.running = true; this.last = performance.now();
    this.id = setInterval(() => this.tick(), 250);
    this.el.classList.remove('paused');
  }
  pause() { if (!this.running) return; this.tick(); this.running = false; clearInterval(this.id); this.el.classList.add('paused'); }
  tick() {
    const now = performance.now();
    this.left -= (now - this.last) / 1000; this.last = now;
    this.exam.session.timers[this.key] = this.left;
    this.paint();
    if (this.left <= 0 && this.strict) { const cb = this.onExpire; this.stop(); if (cb) cb(); }
  }
  paint() {
    const over = this.left < 0;
    this.el.querySelector('span').textContent = (over ? '+' : '') + fmtTime(Math.abs(this.left));
    this.el.classList.toggle('low', this.strict ? this.left <= 60 : over);
  }
  stop() { clearInterval(this.id); this.running = false; this.key = undefined; this.onExpire = null; }
  hide() { this.stop(); this.el.hidden = true; }
}

export class Exam {
  constructor(session, test, settings) {
    this.session = session; this.test = test; this.settings = settings;
    this.study = session.mode === 'study';
    this.answers = null;
    this.root = document.getElementById('exam');
    this.save = debounce(() => saveSession(this.session), 1500);
    this.audio = null;
    this.aborted = false;
  }

  async ensureAnswers() { if (!this.answers) this.answers = await loadAnswers(this.session.test); return this.answers; }

  buildShell() {
    this.titleEl = h('div', { class: 'title' });
    this.subEl = h('div', { class: 'sub' });
    this.timerEl = h('div', { class: 'timer' + (this.settings.showTimerDigits ? '' : ' hide-digits'), title: 'Click to hide or show the time', hidden: true, role: 'timer',
      onclick: () => this.timerEl.classList.toggle('hide-digits') }, h('span', null, '00:00'));
    this.pauseBtn = this.study ? h('button', { class: 'btn sm', onclick: () => this.togglePause() }, 'Pause') : null;
    this.fsBtn = h('button', { class: 'btn sm', onclick: () => this.toggleFullscreen() }, 'Full screen');
    this.top = h('div', { class: 'exam-top' },
      h('div', null, this.titleEl, this.subEl), h('span', { class: 'mode-tag' + (this.study ? ' study' : '') }, this.study ? 'Study mode' : 'Exam mode'),
      h('div', { class: 'spacer' }), this.timerEl, this.pauseBtn, this.fsBtn,
      h('button', { class: 'btn sm', onclick: () => this.exitDialog() }, 'Save & exit'));
    this.body = h('div', { class: 'exam-body' });
    this.foot = h('div', { class: 'exam-foot' });
    mount(this.root, this.top, this.body, this.foot);
    this.root.hidden = false;
    document.getElementById('app').hidden = true;
    this.timer = new Timer(this);
    this._unload = () => { saveSession(this.session); };
    window.addEventListener('beforeunload', this._unload);
    this._key = (e) => this.onKey && this.onKey(e);
    document.addEventListener('keydown', this._key);
    this._tick = setInterval(() => saveSession(this.session), 8000);
  }

  header(title, sub) { this.titleEl.textContent = title; this.subEl.textContent = sub || ''; }
  togglePause() {
    if (this.timer.running) { this.timer.pause(); this.pauseBtn.textContent = 'Resume'; if (this.audio) this.audio.pause(); }
    else { this.timer.resume(); this.pauseBtn.textContent = 'Pause'; }
  }
  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen(); else if (this.root.requestFullscreen) this.root.requestFullscreen().catch(() => {});
  }
  stopAudio() { if (this.audio) { this.audio.pause(); this.audio.src = ''; this.audio = null; } }

  async exitDialog() {
    const wasRunning = this.timer.running;
    if (!this.study) { /* the clock keeps running in exam mode while the dialog is open */ } else this.timer.pause();
    const v = await modal({
      title: 'Leave the test?',
      body: h('p', null, this.study ? 'Your progress is saved. You can resume this test later from the Practice Tests page.'
        : 'Your answers so far are saved and you can resume later, but in a real examination you could not pause. Audio that was playing will restart from the beginning of that item.'),
      actions: [{ label: 'Continue the test', value: 'stay', class: 'primary' }, { label: 'Save and exit', value: 'exit' }, { label: 'Discard this attempt', value: 'discard', class: 'danger' }],
    });
    if (v === 'exit') { await saveSession(this.session); this.close('#/tests'); }
    else if (v === 'discard') {
      if (await confirmDialog('Discard attempt', 'All answers in this unfinished attempt will be deleted. This cannot be undone.', 'Discard', true)) { await deleteSession(this.session.id); this.close('#/tests'); }
    } else if (this.study && wasRunning) this.timer.resume();
  }

  close(hash) {
    this.aborted = true;
    this.stopAudio(); this.timer.stop();
    clearInterval(this._tick);
    window.removeEventListener('beforeunload', this._unload);
    document.removeEventListener('keydown', this._key);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (this.cleanup) { try { this.cleanup(); } catch { /* ignore */ } }
    clear(this.root); this.root.hidden = true;
    document.getElementById('app').hidden = false;
    if (hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
  }

  /** Untimed screen with a single Continue button. */
  directions(title, lines, button = 'Continue') {
    this.timer.hide();
    return new Promise((resolve) => {
      this.onKey = null;
      mount(this.body, h('div', { class: 'directions card' }, h('h1', null, title),
        lines.map((l) => (Array.isArray(l) ? h('ul', null, l.map((x) => h('li', null, x))) : h('p', null, l))),
        h('div', { class: 'mt2' }, h('button', { class: 'btn primary lg', onclick: () => resolve() }, button))));
      mount(this.foot, h('span', { class: 'muted small' }, 'The clock is not running on this screen.'));
      this.body.scrollTop = 0;
      const b = this.body.querySelector('button'); if (b) b.focus();
    });
  }

  async run() {
    this.buildShell();
    const s = this.session;
    try {
      for (const section of s.sections) {
        if (s.done.includes(section)) continue;
        if (this.aborted) return;
        if (section === 'reading') await runReading(this);
        else if (section === 'listening') await runListening(this);
        else if (section === 'writing') await runWriting(this);
        else if (section === 'speaking') await runSpeaking(this);
        if (this.aborted) return;
        s.done.push(section); s.pos = null;
        await saveSession(s);
      }
      this.timer.hide();
      this.header('Scoring', '');
      mount(this.body, h('div', { class: 'directions card center' }, h('h1', null, 'Scoring your test…'), h('p', { class: 'muted' }, 'Checking answers and preparing feedback.')));
      mount(this.foot);
      const attemptId = await finalizeSession(this);
      this.close('#/review/' + attemptId);
    } catch (e) {
      if (this.aborted) return;
      console.error(e);
      await saveSession(s);
      await modal({ title: 'Something went wrong', body: [h('p', null, 'The test could not continue. Your progress has been saved and you can resume from the Practice Tests page.'), h('p', { class: 'small muted' }, String(e && e.message ? e.message : e))] });
      this.close('#/tests');
    }
  }
}

export async function launch(session) {
  const [test, settings] = await Promise.all([loadTest(session.test), getSettings()]);
  const exam = new Exam(session, test, settings);
  await saveSession(session);
  exam.run();
  return exam;
}

// ------------------------------------------------------------------------------------------------
// Shared question rendering

const LETTERS = ['A', 'B', 'C', 'D'];

/** Multiple-choice block. Returns the element; calls onChange(index) when the candidate picks. */
export function mcq(exam, q, { label, onChange, locked = false }) {
  const s = exam.session;
  const reveal = exam.study && s.checked[q.id] && exam.answers;
  const key = reveal ? exam.answers[q.id] : null;
  const box = h('div', null, h('div', { class: 'qnum' }, label), h('div', { class: 'qstem' }, q.q));
  const opts = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': q.q });
  q.opts.forEach((text, i) => {
    const chosen = s.responses[q.id] === i;
    let cls = 'opt';
    if (key) { if (i === key.answer) cls += ' correct'; else if (chosen) cls += ' wrong'; }
    opts.append(h('button', {
      class: cls, role: 'radio', 'aria-checked': chosen ? 'true' : 'false', disabled: locked || !!key,
      onclick: () => { s.responses[q.id] = i; exam.save(); onChange && onChange(i); },
    }, h('span', { class: 'mark' }, LETTERS[i]), h('span', null, text)));
  });
  box.append(opts);
  if (key) box.append(h('div', { class: 'explain' }, h('b', null, s.responses[q.id] === key.answer ? 'Correct. ' : 'Not quite. '), key.why));
  return box;
}

export function studyCheckButton(exam, ids, rerender) {
  if (!exam.study) return null;
  const s = exam.session;
  if (ids.every((id) => s.checked[id])) return null;
  return h('button', { class: 'btn', onclick: async () => { await exam.ensureAnswers(); ids.forEach((id) => { s.checked[id] = true; }); exam.save(); rerender(); } }, 'Check answer');
}

export function dailyText(set) {
  const frame = h('div', { class: 'frame' });
  if (set.format === 'text_messages') {
    const lines = set.body.split('\n').filter((l) => l.trim());
    const first = (lines[0] || '').split(':')[0];
    frame.append(h('div', { class: 'sms' }, lines.map((l) => {
      const i = l.indexOf(':');
      const who = i > 0 ? l.slice(0, i).trim() : '';
      return h('div', { class: 'b' + (who && who !== first ? ' me' : '') }, who && h('span', { class: 'who' }, who), i > 0 ? l.slice(i + 1).trim() : l);
    })));
  } else frame.append(renderLight(set.body));
  return h('div', { class: 'daily' }, h('div', { class: 'dl-title' }, set.title || set.format), frame);
}

function ctwBlock(exam, set, rerender) {
  const s = exam.session;
  const reveal = exam.study && set.blanks.every((b) => s.checked[b]) && exam.answers;
  const p = h('p', { class: 'ctw' });
  let n = 0;
  for (const seg of set.segments) {
    if (seg.t !== undefined) { p.append(seg.t); continue; }
    n++;
    const key = reveal ? exam.answers[seg.b] : null;
    const val = s.responses[seg.b] || '';
    const ok = key && [key.answer, ...(key.alt || [])].some((a) => a.toLowerCase() === (seg.pre + val).toLowerCase());
    const input = h('input', {
      type: 'text', maxlength: seg.n, size: seg.n, value: val, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      'aria-label': `Blank ${n}: ${seg.pre} plus ${seg.n} missing letters`, disabled: !!key, class: key ? (ok ? 'ok' : 'no') : '',
      style: { width: `calc(${seg.n}ch + ${seg.n * 0.16 + 0.5}em)` },
      oninput: (e) => {
        e.target.value = e.target.value.replace(/[^A-Za-z]/g, '');
        s.responses[seg.b] = e.target.value; exam.save();
        if (e.target.value.length >= seg.n) { const all = [...p.querySelectorAll('input')]; const nx = all[all.indexOf(e.target) + 1]; if (nx) nx.focus(); }
      },
      onkeydown: (e) => {
        if (e.key === 'Backspace' && e.target.value === '') { const all = [...p.querySelectorAll('input')]; const pv = all[all.indexOf(e.target) - 1]; if (pv) { pv.focus(); e.preventDefault(); } }
      },
    });
    p.append(h('span', { class: 'gap' }, h('span', { class: 'pre' }, seg.pre), input, key && !ok ? h('span', { class: 'fix' }, key.answer) : null));
  }
  const box = h('div', { class: 'qpanel' }, h('div', { class: 'qnum' }, 'Complete the Words'),
    h('p', { class: 'muted' }, 'Fill in the missing letters to complete each word. The number of letters you can type equals the number of letters missing.'), p);
  if (reveal) box.append(h('div', { class: 'explain' }, h('b', null, 'Notes: '), h('ol', null, set.blanks.map((b) => h('li', null, h('strong', null, exam.answers[b].answer), ' — ', exam.answers[b].why)))));
  else { const c = studyCheckButton(exam, set.blanks, rerender); if (c) box.append(h('div', { class: 'mt' }, c)); }
  return box;
}

// ------------------------------------------------------------------------------------------------
// Reading

function readingPages(sets) {
  const pages = [];
  let qn = 0;
  for (const set of sets) {
    if (set.type === 'ctw') { pages.push({ set, ids: set.blanks, first: qn + 1, last: qn + set.blanks.length }); qn += set.blanks.length; }
    else set.questions.forEach((q) => { qn++; pages.push({ set, q, ids: [q.id], first: qn, last: qn }); });
  }
  return { pages, total: qn };
}

/** One timed module with free navigation. Resolves when submitted or when time runs out. */
function runObjectiveModule(exam, { section, stage, sets, seconds, title, sub }) {
  const s = exam.session;
  const { pages, total } = readingPages(sets);
  let p = s.pos && s.pos.section === section && s.pos.stage === stage ? Math.min(s.pos.page || 0, pages.length - 1) : 0;
  return new Promise((resolve) => {
    const answered = (pg) => pg.ids.every((id) => { const v = s.responses[id]; return v !== undefined && v !== null && v !== ''; });
    const finish = async (auto) => {
      if (!auto) {
        const open = pages.filter((pg) => !answered(pg)).length;
        const ok = await confirmDialog('Finish this part?', (open ? `${open} screen(s) still have unanswered items. ` : '') +
          (exam.study ? 'You will move on to the next part.' : 'You will not be able to return to these questions.'), 'Finish this part');
        if (!ok) return;
      } else toast('Time is up for this part.');
      exam.timer.stop(); exam.onKey = null; resolve();
    };
    const go = (i) => { p = Math.max(0, Math.min(pages.length - 1, i)); s.pos = { section, stage, page: p }; exam.save(); render(); };
    const render = () => {
      const pg = pages[p];
      exam.header(title, `${sub} · ${TYPE_LABEL[pg.set.type]} · ${pg.first === pg.last ? 'Question ' + pg.first : 'Questions ' + pg.first + '–' + pg.last} of ${total}`);
      if (pg.set.type === 'ctw') mount(exam.body, h('div', { class: 'single' }, ctwBlock(exam, pg.set, render)));
      else {
        const left = pg.set.type === 'daily' ? h('div', { class: 'passage' }, dailyText(pg.set))
          : h('div', { class: 'passage', dataset: { savewords: '1' } }, h('h3', null, pg.set.title), pg.set.text.split('\n\n').map((t) => h('p', null, t)));
        const qp = h('div', { class: 'qpanel' }, mcq(exam, pg.q, { label: `Question ${pg.first} of ${total}`, onChange: render }));
        const c = studyCheckButton(exam, [pg.q.id], render); if (c) qp.append(h('div', { class: 'mt' }, c));
        const keepScroll = exam.body.querySelector('.passage') && exam._lastSet === pg.set.id ? exam.body.querySelector('.passage').scrollTop : 0;
        mount(exam.body, h('div', { class: 'split' }, left, qp));
        left.scrollTop = keepScroll;
      }
      exam._lastSet = pg.set.id;
      mount(exam.foot,
        h('button', { class: 'btn', disabled: p === 0, onclick: () => go(p - 1) }, '← Back'),
        h('div', { class: 'progress-dots', role: 'navigation', 'aria-label': 'Question navigator' }, pages.map((x, i) =>
          h('button', { class: (i === p ? 'cur' : answered(x) ? 'done' : ''), title: x.first === x.last ? 'Question ' + x.first : `Questions ${x.first}–${x.last}`, onclick: () => go(i) }, x.first === x.last ? x.first : x.first + '+'))),
        p < pages.length - 1 ? h('button', { class: 'btn primary', onclick: () => go(p + 1) }, 'Next →')
          : h('button', { class: 'btn primary', onclick: () => finish(false) }, 'Finish this part'));
    };
    exam.onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || document.querySelector('.modal-back')) return;
      const pg = pages[p];
      const idx = 'abcd'.indexOf(e.key.toLowerCase());
      if (pg.q && idx >= 0 && !(exam.study && s.checked[pg.q.id])) { s.responses[pg.q.id] = idx; exam.save(); render(); }
      else if (e.key === 'ArrowRight' && p < pages.length - 1) go(p + 1);
      else if (e.key === 'ArrowLeft' && p > 0) go(p - 1);
    };
    s.pos = { section, stage, page: p };
    exam.timer.start(`${section}.${stage}`, seconds, { strict: !exam.study, onExpire: () => finish(true) });
    render();
  });
}

function stageList(exam, section) {
  const s = exam.session, t = exam.test[section];
  if (s.drill) {
    const sets = ['router', 'lower', 'upper'].flatMap((m) => t[m]).filter((x) => x.type === s.drill.type);
    return [{ stage: 'drill', sets }];
  }
  return null;
}

async function decidePath(exam, section) {
  const s = exam.session;
  if (s.path[section]) return s.path[section];
  if (s.form === 'fixed') { s.path[section] = 'upper'; s.routing[section] = { fixed: true }; }
  else {
    const r = route(section, exam.test, s.responses, await exam.ensureAnswers());
    s.path[section] = r.path; s.routing[section] = { correct: r.correct, total: r.total, share: r.share };
  }
  await saveSession(s);
  return s.path[section];
}

async function runReading(exam) {
  const s = exam.session, t = exam.test.reading;
  const drill = stageList(exam, 'reading');
  const resumeStage = s.pos && s.pos.section === 'reading' ? s.pos.stage : null;
  if (drill) {
    if (!resumeStage) await exam.directions('Reading practice: ' + TYPE_LABEL[s.drill.type], ['This practice set contains every task of this type from the test.', exam.study ? 'Study mode: the clock is a guide only and you can check each answer.' : 'The clock is strict.']);
    const n = moduleItems(drill[0].sets).length;
    await runObjectiveModule(exam, { section: 'reading', stage: 'drill', sets: drill[0].sets, seconds: Math.round(n * 36), title: 'Reading practice', sub: 'Test ' + s.test });
    s.path.reading = 'drill';
    return;
  }
  if (!resumeStage) {
    await exam.directions('Reading Section', [
      'This section measures how well you understand academic and everyday texts in English. It has two parts and takes about 30 minutes.',
      ['Complete the Words: type the missing letters of each incomplete word.', 'Read in Daily Life: answer questions about short everyday texts.', 'Read an Academic Passage: answer questions about a short academic text.'],
      'Within each part you can move backward and forward and change your answers. When a part ends, you cannot return to it.',
      s.form === 'adaptive' ? 'This is an adaptive practice form: your results in Part 1 decide whether Part 2 is the lower or the upper module.' : 'This is the fixed form: everyone receives the same Part 2 (the upper module).',
    ], 'Begin Part 1');
  }
  if (!resumeStage || resumeStage === 'router') {
    await runObjectiveModule(exam, { section: 'reading', stage: 'router', sets: t.router, seconds: STRUCTURE.reading.routerMin * 60, title: 'Reading', sub: 'Part 1 of 2' });
    if (exam.aborted) return;
    s.pos = { section: 'reading', stage: 'between', page: 0 };
  }
  const path = await decidePath(exam, 'reading');
  if (!resumeStage || resumeStage === 'router' || resumeStage === 'between') {
    await exam.directions('Reading: Part 2', ['Part 1 is complete and can no longer be changed.', exam.study ? `Your Part 1 result selected the ${path} module.` : 'Part 2 has 15 questions and a new time limit of 9 minutes.'], 'Begin Part 2');
  }
  await runObjectiveModule(exam, { section: 'reading', stage: path, sets: t[path], seconds: STRUCTURE.reading.stage2Min * 60, title: 'Reading', sub: 'Part 2 of 2' });
}

// ------------------------------------------------------------------------------------------------
// Listening

const FACE = { us_f1: '👩', us_f2: '👩‍🦱', uk_f1: '👩‍🦰', au_f1: '👱‍♀️', us_m1: '👨', us_m2: '🧔', uk_m1: '👨‍🦱', au_m1: '👱‍♂️' };

/** Plays one recording. Exam mode: once, no controls. Study mode: pause/replay and transcript. */
export function playAudio(exam, { src, context, speakers = [], heading, transcriptId }) {
  return new Promise((resolve) => {
    const s = exam.session;
    const bar = h('i');
    const status = h('p', { class: 'phase' }, 'Loading audio…');
    const faces = h('div', { class: 'speakers' }, (speakers.length ? speakers : ['us_f1']).map((v) => h('div', { class: 'avatar on', title: 'Speaker' }, FACE[v] || '🙂')));
    const extra = h('div');
    const nextBtn = h('button', { class: 'btn primary', hidden: true, onclick: () => done() }, 'Continue →');
    mount(exam.body, h('div', { class: 'listen-stage card' }, h('h2', null, heading), context && h('p', { class: 'muted' }, context), faces,
      h('div', { class: 'aprog', role: 'progressbar', 'aria-label': 'Audio progress' }, bar), status, extra));
    mount(exam.foot, h('span', { class: 'muted small grow' }, exam.study ? 'Study mode: you may replay the recording.' : 'The recording plays once. You cannot pause or replay it.'), nextBtn);
    exam.onKey = null;
    exam.stopAudio();
    const a = new Audio(src);
    exam.audio = a;
    let finished = false;
    const done = () => { if (finished) return; finished = true; a.pause(); exam.audio = null; resolve(); };
    a.addEventListener('timeupdate', () => { if (a.duration) bar.style.width = (100 * a.currentTime) / a.duration + '%'; });
    a.addEventListener('playing', () => { status.textContent = 'Listening…'; });
    a.addEventListener('ended', () => {
      bar.style.width = '100%';
      if (!exam.study) { setTimeout(done, 600); return; }
      status.textContent = 'Recording finished';
      nextBtn.hidden = false; nextBtn.focus();
    });
    a.addEventListener('error', () => {
      status.textContent = 'This recording could not be played.';
      extra.append(h('div', { class: 'note warn' }, 'The audio file is missing or damaged (' + src + '). Check that the audio folder was copied completely.'));
      nextBtn.hidden = false;
    });
    if (exam.study) {
      const tr = h('div');
      extra.append(h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '1rem' } },
        h('button', { class: 'btn sm', onclick: () => { if (a.paused) a.play(); else a.pause(); } }, 'Pause / play'),
        h('button', { class: 'btn sm', onclick: () => { a.currentTime = 0; a.play(); nextBtn.hidden = true; } }, 'Replay'),
        transcriptId && h('button', { class: 'btn sm', onclick: async () => { const ans = await exam.ensureAnswers(); mount(tr, transcriptBlock(ans[transcriptId])); } }, 'Show transcript'),
        h('button', { class: 'btn sm', onclick: () => done() }, 'Skip to questions')), tr);
    }
    a.play().catch(() => {
      status.textContent = 'Click the button to start the recording.';
      extra.prepend(h('button', { class: 'btn primary', onclick: (e) => { e.target.remove(); a.play(); } }, '▶ Play recording'));
    });
    s.played = s.played || {}; s.played[src] = (s.played[src] || 0) + 1;
  });
}

export function transcriptBlock(entry) {
  if (!entry || !entry.transcript) return h('p', { class: 'muted' }, 'No transcript.');
  const multi = new Set(entry.transcript.map((x) => x.voice)).size > 1;
  const names = {};
  entry.transcript.forEach((x) => { if (!(x.voice in names)) names[x.voice] = (x.voice.includes('_f') ? 'Woman' : 'Man'); });
  return h('div', { class: 'transcript', dataset: { savewords: '1' } }, entry.transcript.map((x) => h('p', null, multi && h('span', { class: 'sp' }, names[x.voice] + ':'), x.text)));
}

function listeningBudget(exam, sets, minutes) {
  const audio = sets.reduce((sum, st) => sum + (exam.test.audio[st.audio] || estimateAudio(st)), 0);
  const items = sets.reduce((n, st) => n + st.questions.length, 0);
  return Math.max(Math.round(minutes * 60 - audio), items * 20);
}
function estimateAudio(st) { return st.type === 'lcr' ? 5 : st.type === 'talk' ? 85 : 42; }

function runListeningModule(exam, { stage, sets, seconds, sub }) {
  const s = exam.session;
  const total = sets.reduce((n, st) => n + st.questions.length, 0);
  let si = s.pos && s.pos.section === 'listening' && s.pos.stage === stage ? Math.min(s.pos.page || 0, sets.length) : 0;
  const key = `listening.${stage}`;
  let expired = false;
  return new Promise((resolve) => {
    const firstNo = (idx) => sets.slice(0, idx).reduce((n, st) => n + st.questions.length, 0) + 1;
    const askQuestion = (set, q, no) => new Promise((res) => {
      const render = () => {
        exam.header('Listening', `${sub} · ${TYPE_LABEL[set.type]} · Question ${no} of ${total}`);
        const qp = h('div', { class: 'qpanel' }, mcq(exam, q, { label: `Question ${no} of ${total}`, onChange: render }));
        const c = studyCheckButton(exam, [q.id], render); if (c) qp.append(h('div', { class: 'mt' }, c));
        if (exam.study) qp.append(h('div', { class: 'mt' }, h('button', { class: 'btn sm', onclick: async () => { exam.timer.pause(); await playAudio(exam, { src: '/' + set.audio, context: set.context, speakers: set.speakers, heading: TYPE_LABEL[set.type], transcriptId: set.id }); exam.timer.resume(); render(); } }, 'Listen again')));
        mount(exam.body, h('div', { class: 'single' }, set.context && set.type !== 'lcr' ? h('p', { class: 'muted' }, set.context) : null, qp));
        mount(exam.foot, h('span', { class: 'muted small grow' }, exam.study ? '' : 'You cannot return to a question after you continue.'),
          h('button', { class: 'btn primary', onclick: async () => {
            const v = s.responses[q.id];
            if ((v === undefined || v === null) && !(await confirmDialog('No answer selected', 'Continue without answering this question?', 'Continue'))) return;
            exam.onKey = null; res();
          } }, 'Next →'));
      };
      exam.onKey = (e) => {
        if (document.querySelector('.modal-back')) return;
        const idx = 'abcd'.indexOf(e.key.toLowerCase());
        if (idx >= 0 && !(exam.study && s.checked[q.id])) { s.responses[q.id] = idx; exam.save(); render(); }
      };
      render();
    });
    (async () => {
      exam.timer.start(key, seconds, { strict: !exam.study, onExpire: () => { expired = true; toast('Time is up for this part.'); exam.stopAudio(); const b = exam.foot.querySelector('.btn.primary'); exam.onKey = null; resolveAll(); if (b) b.disabled = true; } });
      exam.timer.pause();
      let resolveAll = () => {};
      const stop = new Promise((r) => { resolveAll = r; });
      const loop = (async () => {
        for (; si < sets.length; si++) {
          if (expired || exam.aborted) return;
          const set = sets[si];
          s.pos = { section: 'listening', stage, page: si }; exam.save();
          exam.header('Listening', `${sub} · ${TYPE_LABEL[set.type]}`);
          exam.timer.pause();
          await playAudio(exam, { src: '/' + set.audio, context: set.type === 'lcr' ? 'Listen to the speaker. Then choose the best response.' : set.context, speakers: set.speakers || [], heading: TYPE_LABEL[set.type], transcriptId: set.id });
          if (expired || exam.aborted) return;
          exam.timer.resume();
          let no = firstNo(si);
          for (const q of set.questions) { await askQuestion(set, q, no++); if (expired || exam.aborted) return; }
        }
      })();
      await Promise.race([loop, stop]);
      exam.timer.stop(); exam.onKey = null; exam.stopAudio();
      resolve();
    })();
  });
}

async function runListening(exam) {
  const s = exam.session, t = exam.test.listening;
  const resumeStage = s.pos && s.pos.section === 'listening' ? s.pos.stage : null;
  if (s.drill) {
    const sets = ['router', 'lower', 'upper'].flatMap((m) => t[m]).filter((x) => x.type === s.drill.type);
    if (!resumeStage) await exam.directions('Listening practice: ' + TYPE_LABEL[s.drill.type], ['This practice set contains every task of this type from the test.', 'Check your sound now. ' + (exam.study ? 'In Study mode you can replay recordings and read transcripts.' : 'Each recording plays once.')]);
    await runListeningModule(exam, { stage: 'drill', sets, seconds: sets.reduce((n, x) => n + x.questions.length, 0) * 30, sub: 'Practice' });
    s.path.listening = 'drill';
    return;
  }
  if (!resumeStage) {
    await exam.directions('Listening Section', [
      'This section measures how well you understand spoken English in everyday and academic situations. It has two parts and takes about 29 minutes.',
      ['Listen and Choose a Response: hear one sentence and choose the best reply.', 'Listen to a Conversation, an Announcement or an Academic Talk, then answer questions about it.'],
      'Each recording is played once only. You cannot go back to a question after you move on. The clock runs only while you are answering.',
      'Put on your headphones and set a comfortable volume before you begin.',
    ], 'Begin Part 1');
  }
  if (!resumeStage || resumeStage === 'router') {
    await runListeningModule(exam, { stage: 'router', sets: t.router, seconds: listeningBudget(exam, t.router, STRUCTURE.listening.routerMin), sub: 'Part 1 of 2' });
    if (exam.aborted) return;
    s.pos = { section: 'listening', stage: 'between', page: 0 };
  }
  const path = await decidePath(exam, 'listening');
  if (!resumeStage || resumeStage === 'router' || resumeStage === 'between') {
    await exam.directions('Listening: Part 2', ['Part 1 is complete.', exam.study ? `Your Part 1 result selected the ${path} module.` : 'Part 2 has 16 questions.'], 'Begin Part 2');
  }
  await runListeningModule(exam, { stage: path, sets: t[path], seconds: listeningBudget(exam, t[path], path === 'lower' ? STRUCTURE.listening.lowerMin : STRUCTURE.listening.upperMin), sub: 'Part 2 of 2' });
}

export { SECTION_LABEL };
