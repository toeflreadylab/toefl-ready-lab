// Exam engine, part 2: Writing (Build a Sentence, Email, Academic Discussion) and
// Speaking (Listen and Repeat, Take an Interview) with microphone recording.

import { h, mount, fmtTime, modal, confirmDialog, toast, wordCount, TYPE_LABEL } from './util.js';
import { store, saveSession } from './store.js';
import { STRUCTURE } from './data.js';
import { playAudio, studyCheckButton } from './exam.js';
import { Recorder, openMic, closeMic, micSupported, beep, speechRecognitionAvailable } from './recorder.js';

// ------------------------------------------------------------------------------------------------
// Writing

function buildItem(exam, item, no, total, rerender) {
  const s = exam.session;
  let resp = s.responses[item.id];
  if (!Array.isArray(resp) || resp.length !== item.slots) resp = s.responses[item.id] = new Array(item.slots).fill(null);
  const reveal = exam.study && s.checked[item.id] && exam.answers;
  const key = reveal ? exam.answers[item.id] : null;
  // Tiles are identified by index so that two tiles with the same text stay distinct.
  const used = new Array(item.tiles.length).fill(false);
  const placed = resp.map((text) => { if (text === null) return -1; const i = item.tiles.findIndex((t, k) => t === text && !used[k]); if (i >= 0) used[i] = true; return i; });
  const set = () => { exam.save(); rerender(); };
  const place = (tileIdx, slot) => {
    if (key) return;
    const from = placed.indexOf(tileIdx);
    if (slot === undefined) slot = resp.indexOf(null);
    if (slot < 0) return;
    const displaced = resp[slot];
    resp[slot] = item.tiles[tileIdx];
    if (from >= 0 && from !== slot) resp[from] = displaced; // swap when dragging between slots
    set();
  };
  const unplace = (slot) => { if (key) return; resp[slot] = null; set(); };
  const tileEl = (i, slot) => h('button', {
    class: 'tile' + (slot !== undefined ? ' placed' : ''), draggable: key ? null : 'true', disabled: !!key,
    ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; },
    onclick: () => (slot !== undefined ? unplace(slot) : place(i)),
    'aria-label': (slot !== undefined ? 'Remove ' : 'Place ') + item.tiles[i],
  }, item.tiles[i]);
  const line = h('div', { class: 'bas-line', 'aria-label': 'Your sentence' }, item.pre && h('span', null, item.pre));
  resp.forEach((text, slot) => {
    const sl = h('span', {
      class: 'slot',
      ondragover: (e) => { e.preventDefault(); sl.classList.add('over'); }, ondragleave: () => sl.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); sl.classList.remove('over'); const i = Number(e.dataTransfer.getData('text/plain')); if (!Number.isNaN(i)) place(i, slot); },
    }, text !== null && placed[slot] >= 0 ? tileEl(placed[slot], slot) : null);
    line.append(sl);
  });
  if (item.post) line.append(h('span', null, item.post));
  const bank = h('div', { class: 'tile-bank', 'aria-label': 'Word bank',
    ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const i = Number(e.dataTransfer.getData('text/plain')); const sl = placed.indexOf(i); if (sl >= 0) unplace(sl); } },
  item.tiles.map((t, i) => (used[i] ? null : tileEl(i))));
  const box = h('div', { class: 'qpanel' }, h('div', { class: 'qnum' }, `Build a Sentence · ${no} of ${total}`),
    h('p', { class: 'muted' }, 'Move the words into the spaces to make a correct sentence. Click a word to place it, click it again to remove it, or drag it. Not every word is always needed.'),
    h('div', { class: 'bas-prompt' }, h('span', { class: 'tiny muted' }, 'Your classmate says:'), h('div', null, item.prompt)), line, bank,
    h('div', { class: 'mt' }, h('button', { class: 'btn sm', disabled: !!key, onclick: () => { resp.fill(null); set(); } }, 'Clear')));
  if (key) {
    const ok = [key.answer, ...(key.alt || [])].some((a) => a.length === resp.length && a.every((x, i) => x === resp[i]));
    box.append(h('div', { class: 'explain' }, h('b', null, ok ? 'Correct. ' : 'Not quite. '), h('div', null, h('strong', null, key.sentence)), h('div', { class: 'mt' }, h('span', { class: 'pill' }, key.focus), ' ', key.why)));
  } else { const c = studyCheckButton(exam, [item.id], rerender); if (c) box.append(h('div', { class: 'mt' }, c)); }
  return box;
}

function runBuild(exam) {
  const s = exam.session, items = exam.test.writing.build;
  let p = s.pos && s.pos.section === 'writing' && s.pos.stage === 'build' ? Math.min(s.pos.page || 0, items.length - 1) : 0;
  return new Promise((resolve) => {
    const filled = (it) => Array.isArray(s.responses[it.id]) && s.responses[it.id].every((x) => x !== null);
    const finish = async (auto) => {
      if (!auto) {
        const open = items.filter((it) => !filled(it)).length;
        if (!(await confirmDialog('Finish Build a Sentence?', (open ? `${open} sentence(s) are incomplete. ` : '') + 'You will not be able to return to these items.', 'Finish'))) return;
      } else toast('Time is up for Build a Sentence.');
      exam.timer.stop(); resolve();
    };
    const go = (i) => { p = Math.max(0, Math.min(items.length - 1, i)); s.pos = { section: 'writing', stage: 'build', page: p }; exam.save(); render(); };
    const render = () => {
      exam.header('Writing', `Build a Sentence · ${p + 1} of ${items.length}`);
      mount(exam.body, h('div', { class: 'single' }, buildItem(exam, items[p], p + 1, items.length, render)));
      mount(exam.foot, h('button', { class: 'btn', disabled: p === 0, onclick: () => go(p - 1) }, '← Back'),
        h('div', { class: 'progress-dots' }, items.map((it, i) => h('button', { class: i === p ? 'cur' : filled(it) ? 'done' : '', onclick: () => go(i) }, i + 1))),
        p < items.length - 1 ? h('button', { class: 'btn primary', onclick: () => go(p + 1) }, 'Next →') : h('button', { class: 'btn primary', onclick: () => finish(false) }, 'Finish'));
    };
    exam.onKey = null;
    s.pos = { section: 'writing', stage: 'build', page: p };
    exam.timer.start('writing.build', STRUCTURE.writing.buildSec, { strict: !exam.study, onExpire: () => finish(true) });
    render();
  });
}

function runEssay(exam, { stage, id, seconds, title, left, placeholder, minWords }) {
  const s = exam.session;
  return new Promise((resolve) => {
    const count = h('span', { class: 'muted small' });
    const ta = h('textarea', { placeholder, spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', 'aria-label': 'Your response',
      oninput: () => { s.responses[id] = ta.value; paint(); exam.save(); } });
    ta.value = s.responses[id] || '';
    const paint = () => { count.textContent = `Word count: ${wordCount(ta.value)}`; };
    const finish = async (auto) => {
      if (!auto) {
        const n = wordCount(ta.value);
        const warn = n < minWords ? `Your response has only ${n} words. ` : '';
        if (!(await confirmDialog('Submit this response?', warn + 'You will not be able to change it afterwards.', 'Submit'))) return;
      } else toast('Time is up. Your response has been submitted.');
      s.responses[id] = ta.value; exam.timer.stop(); resolve();
    };
    exam.onKey = null;
    exam.header('Writing', title);
    mount(exam.body, h('div', { class: 'split' }, h('div', { class: 'passage' }, left),
      h('div', { class: 'qpanel write-box' }, h('div', { class: 'row between' }, h('div', { class: 'qnum' }, 'Your response'), count), ta,
        h('p', { class: 'tiny muted mt' }, 'Spell-checking is switched off, as in the real test. Your text is saved automatically.'))));
    mount(exam.foot, h('span', { class: 'grow muted small' }, exam.study ? 'Study mode: the time limit is shown as a guide.' : 'Your response is submitted automatically when the time ends.'),
      h('button', { class: 'btn primary', onclick: () => finish(false) }, 'Submit response'));
    paint();
    s.pos = { section: 'writing', stage, page: 0 };
    exam.timer.start('writing.' + stage, seconds, { strict: !exam.study, onExpire: () => finish(true) });
    ta.focus();
  });
}

export async function runWriting(exam) {
  const s = exam.session, w = exam.test.writing;
  const only = s.drill ? s.drill.type : null;
  const stage = s.pos && s.pos.section === 'writing' ? s.pos.stage : null;
  const order = ['build', 'email', 'discussion'].filter((x) => !only || only === x);
  const startAt = stage ? Math.max(0, order.indexOf(stage)) : 0;
  if (!stage) {
    await exam.directions(only ? 'Writing practice: ' + TYPE_LABEL[only] : 'Writing Section', [
      'This section measures your ability to write in English in academic and everyday campus situations. It takes about 23 minutes.',
      [!only || only === 'build' ? 'Build a Sentence: 10 items, about 6 minutes in total.' : null, !only || only === 'email' ? 'Write an Email: 7 minutes.' : null, !only || only === 'discussion' ? 'Write for an Academic Discussion: 10 minutes.' : null].filter(Boolean),
      'Each task has its own time limit. When a task ends you cannot return to it.',
    ], 'Begin');
  }
  for (let i = startAt; i < order.length; i++) {
    if (exam.aborted) return;
    const st = order[i];
    if (st === 'build') await runBuild(exam);
    else if (st === 'email') {
      const e = w.email;
      if (stage !== 'email') await exam.directions('Write an Email', ['You will read about a situation and write an email in response.', 'You have 7 minutes. Your email must do everything listed in the task. Write in complete sentences.'], 'Begin');
      await runEssay(exam, { stage: 'email', id: e.id, seconds: e.seconds, title: 'Write an Email', minWords: 60, placeholder: 'Write your email here…',
        left: [h('h3', null, 'Write an Email'), h('p', null, e.scenario), h('p', null, h('strong', null, 'In your email, do the following:')), h('ul', null, e.bullets.map((b) => h('li', null, b))),
          h('p', { class: 'muted small' }, 'Write as much as you can, in complete sentences. An effective response is usually 100 words or more.'),
          h('div', { class: 'frame small', style: { marginTop: '1rem' } }, h('div', null, h('strong', null, 'To: '), e.to), h('div', null, h('strong', null, 'Subject: '), e.subject_hint))] });
    } else {
      const d = w.discussion;
      if (stage !== 'discussion') await exam.directions('Write for an Academic Discussion', ['Your professor is teaching a class and has posted a question. Two classmates have already replied.', 'You have 10 minutes to write a post that states and supports your own opinion and contributes to the discussion. An effective response has at least 100 words.'], 'Begin');
      const ini = (n) => n.split(' ').map((x) => x[0]).slice(-2).join('');
      await runEssay(exam, { stage: 'discussion', id: d.id, seconds: d.seconds, title: 'Write for an Academic Discussion', minWords: 80, placeholder: 'Write your post here…',
        left: [h('h3', null, d.course), h('div', { class: 'post' }, h('div', { class: 'who' }, h('i', null, ini(d.professor)), d.professor), h('div', null, d.prof_post)),
          d.students.map((st2) => h('div', { class: 'post' }, h('div', { class: 'who' }, h('i', { style: { background: '#14857a' } }, st2.name[0]), st2.name), h('div', null, st2.post)))] });
    }
  }
}

// ------------------------------------------------------------------------------------------------
// Speaking

async function micCheck(exam) {
  const s = exam.session;
  exam.timer.hide(); exam.onKey = null;
  exam.header('Speaking', 'Microphone check');
  return new Promise((resolve) => {
    const level = h('i'); const status = h('p', { class: 'muted' }, 'Requesting access to your microphone…');
    const playback = h('div');
    const cont = h('button', { class: 'btn primary lg', disabled: true, onclick: () => { exam.cleanup = null; resolve(true); } }, 'Microphone works — continue');
    const skip = h('button', { class: 'btn', onclick: async () => {
      if (await confirmDialog('Continue without recording?', 'Your spoken answers will not be recorded. After the test you can still read the model answers and rate yourself, but no fluency measurements will be available.', 'Continue without microphone')) { s.noMic = true; exam.cleanup = null; resolve(false); }
    } }, 'Continue without a microphone');
    let rec = null;
    const test = h('button', { class: 'btn', disabled: true, onclick: async () => {
      test.disabled = true; status.textContent = 'Recording a 4-second test… say "Testing, one, two, three."';
      rec = new Recorder({ deviceId: exam.settings.micDeviceId, onLevel: (v) => { level.style.width = Math.round(v * 100) + '%'; } });
      try { await rec.start(); } catch (e) { status.textContent = e.message; test.disabled = false; return; }
      setTimeout(async () => {
        const r = await rec.stop(); level.style.width = '0%';
        const heard = r && r.metrics && !r.metrics.silent;
        status.textContent = heard ? 'Your voice was recorded clearly. Play it back to check, then continue.' : 'Almost no sound was detected. Check that the correct microphone is selected in Settings and that it is not muted.';
        mount(playback, h('audio', { controls: true, src: URL.createObjectURL(r.blob) }));
        test.disabled = false; cont.disabled = !heard;
      }, 4000);
    } }, 'Record a test');
    mount(exam.body, h('div', { class: 'rec-stage card' }, h('h2', null, 'Check your microphone'),
      h('p', null, 'The Speaking section records your answers so that you can listen to them afterwards and receive fluency feedback. Recordings stay in this folder on your computer.'),
      h('div', { class: 'level' }, level), status, playback, h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '1rem' } }, test, cont),
      h('div', { class: 'mt' }, skip)));
    mount(exam.foot, h('span', { class: 'muted small' }, 'The clock is not running on this screen.'));
    if (!micSupported()) { status.textContent = 'This browser cannot record audio. Use Microsoft Edge or Google Chrome, started from START_TOEFL.bat.'; return; }
    openMic(exam.settings.micDeviceId).then(() => { status.textContent = 'Microphone found. Record a short test to check the level.'; test.disabled = false; })
      .catch((e) => { status.textContent = e.message; });
    exam.cleanup = () => closeMic();
  });
}

/** Play the prompt, beep, then record for `seconds`. Resolves with the recording result (or null). */
function speakItem(exam, { item, heading, sub, context, speakers, seconds, showText, index, total }) {
  const s = exam.session;
  return new Promise((resolve) => {
    (async () => {
      exam.header('Speaking', `${heading} · ${index} of ${total}`);
      await playAudio(exam, { src: '/' + item.audio, context, speakers, heading: sub });
      if (exam.aborted) return resolve(null);
      const ring = h('div', { class: 'rec-ring live' }, h('div', null, fmtTime(seconds)));
      const level = h('i'); const phase = h('p', { class: 'phase rec' }, 'Speak now');
      const stopBtn = h('button', { class: 'btn', onclick: () => end() }, 'I have finished');
      mount(exam.body, h('div', { class: 'rec-stage card' }, h('h2', null, sub), showText && h('p', { class: 'muted' }, showText), phase, ring, h('div', { class: 'level' }, level),
        s.noMic ? h('p', { class: 'muted small' }, 'No microphone: say your answer aloud; it is not being recorded.') : null));
      mount(exam.foot, h('span', { class: 'grow muted small' }, exam.study ? 'Study mode: you can stop early.' : 'Recording stops automatically.'), exam.study ? stopBtn : null);
      await beep();
      let rec = null, ended = false;
      const t0 = performance.now();
      if (!s.noMic) {
        rec = new Recorder({ deviceId: exam.settings.micDeviceId, recognize: exam.settings.speechRecognition === 'browser' && speechRecognitionAvailable(), onLevel: (v) => { level.style.width = Math.round(v * 100) + '%'; } });
        try { await rec.start(); } catch (e) { toast(e.message, true); rec = null; s.noMic = true; }
      }
      const iv = setInterval(() => {
        const el = (performance.now() - t0) / 1000;
        ring.style.setProperty('--p', Math.min(100, (100 * el) / seconds) + '%');
        ring.firstChild.textContent = fmtTime(seconds - el);
        if (el >= seconds) end();
      }, 100);
      const end = async () => {
        if (ended) return; ended = true; clearInterval(iv);
        phase.textContent = 'Saving…'; phase.classList.remove('rec');
        let out = null;
        if (rec) {
          const r = await rec.stop();
          if (r) {
            const name = `${s.id}_${item.id.replace(/\./g, '-')}.${r.ext}`;
            const url = await store.saveRecording(name, r.blob);
            if (url) s.recordings[item.id] = name;
            s.speech[item.id] = { metrics: r.metrics, transcript: r.transcript || '', duration: r.duration, asr: r.transcript ? 'browser' : null };
            out = r;
          }
        } else s.speech[item.id] = { metrics: null, transcript: '', duration: 0, asr: null };
        await saveSession(s);
        await beep(520, 160);
        resolve(out);
      };
      exam.cleanup = () => { clearInterval(iv); if (rec && !ended) rec.stop(); closeMic(); };
    })();
  });
}

export async function runSpeaking(exam) {
  const s = exam.session, sp = exam.test.speaking;
  const only = s.drill ? s.drill.type : null;
  const pos = s.pos && s.pos.section === 'speaking' ? s.pos : null;
  if (!pos) {
    await exam.directions(only ? 'Speaking practice: ' + TYPE_LABEL[only] : 'Speaking Section', [
      'This section measures your ability to speak English. It takes about 8 minutes and your answers are recorded.',
      [!only || only === 'repeat' ? 'Listen and Repeat: you hear 7 sentences, one at a time, and repeat each one exactly.' : null, !only || only === 'interview' ? 'Take an Interview: an interviewer asks 4 questions. You have 45 seconds to answer each one. There is no preparation time.' : null].filter(Boolean),
      'After each prompt you will hear a beep. Start speaking after the beep.',
      exam.settings.speechRecognition === 'browser' ? 'Automatic transcription is ON (your browser sends audio to its online speech service). You can turn this off in Settings.' : 'Automatic transcription is off. After the test you can type what you said, or mark the words you missed, to receive detailed feedback.',
    ], 'Continue to microphone check');
  }
  if (!s.noMic) await micCheck(exam);
  if (exam.aborted) return;
  const doRepeat = (!only || only === 'repeat') && !(pos && pos.stage === 'interview');
  if (doRepeat) {
    const items = sp.repeat.items;
    let i = pos && pos.stage === 'repeat' ? pos.page : 0;
    if (i === 0) await exam.directions('Listen and Repeat', [sp.repeat.context, 'You will hear each sentence once. After the beep, repeat it exactly as you heard it.'], 'Begin');
    for (; i < items.length; i++) {
      if (exam.aborted) return;
      s.pos = { section: 'speaking', stage: 'repeat', page: i }; exam.save();
      await speakItem(exam, { item: items[i], heading: 'Listen and Repeat', sub: 'Listen and Repeat', context: 'Listen carefully. Then repeat the sentence.', speakers: [], seconds: items[i].seconds, index: i + 1, total: items.length });
    }
  }
  if (!only || only === 'interview') {
    const iv = sp.interview;
    let i = pos && pos.stage === 'interview' ? pos.page : 0;
    if (i === 0) {
      await exam.directions('Take an Interview', [`You will take part in a short interview about: ${iv.topic}.`, 'Listen to each question and answer after the beep. You have 45 seconds for each answer. Try to speak for the whole time.'], 'Begin');
      if (exam.aborted) return;
      exam.header('Speaking', 'Take an Interview');
      await playAudio(exam, { src: '/' + iv.intro_audio, context: 'The interviewer introduces the interview.', speakers: [], heading: 'Take an Interview' });
    }
    for (; i < iv.items.length; i++) {
      if (exam.aborted) return;
      s.pos = { section: 'speaking', stage: 'interview', page: i }; exam.save();
      await speakItem(exam, { item: iv.items[i], heading: 'Take an Interview', sub: `Interview question ${i + 1}`, context: 'Listen to the question.', speakers: [], seconds: iv.items[i].seconds, showText: `Topic: ${iv.topic}`, index: i + 1, total: iv.items.length });
    }
  }
  closeMic(); exam.cleanup = null;
}
