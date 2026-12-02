// Turning a finished session into a scored attempt, and the review page for an attempt.

import { h, mount, fmtBand, fmtDate, fmtTime, modal, toast, confirmDialog, renderLight, wordCount, words, SECTION_LABEL, TYPE_LABEL, SKILL_LABEL, TIER_LABEL, tierPill, cap } from './util.js';
import { store, addAttempt, getAttempt, getHistory, deleteSession, getSettings } from './store.js';
import { loadTest, loadAnswers, loadRubrics } from './data.js';
import { scoreObjective, scoreBuild, scoreWriting, scoreSpeaking, overallBand, CEFR, legacyRange, tally, BAND_TABLE, TIER_OFFSET, LOWER_WEIGHT, LOWER_CAP } from './scoring.js';
import { evaluateEmail, evaluateDiscussion } from './eval-writing.js';
import { scoreRepeat, scoreInterview, alignWords } from './eval-speaking.js';
import { dailyText, transcriptBlock } from './exam.js';
import { saveWordFromSelection } from './vocab.js';

// ------------------------------------------------------------------------------------------------
// Scoring a finished session

function speakingInputs(attempt) { return attempt.speakingInputs || (attempt.speakingInputs = {}); }

export function scoreSpeakingAttempt(attempt, test, answers) {
  const inputs = speakingInputs(attempt);
  const items = {};
  const scores = {};
  const doRepeat = !attempt.drill || attempt.drill.type === 'repeat';
  const doInterview = !attempt.drill || attempt.drill.type === 'interview';
  if (doRepeat) for (const it of test.speaking.repeat.items) {
    const sp = attempt.speech[it.id] || {};
    const inp = inputs[it.id] || {};
    const r = scoreRepeat({ text: answers[it.id].text, metrics: sp.metrics, transcript: inp.transcript || sp.transcript || '', missed: inp.missed || null, selfRating: typeof inp.self === 'number' ? inp.self : null });
    items[it.id] = r; scores[it.id] = r.score;
  }
  if (doInterview) for (const it of test.speaking.interview.items) {
    const sp = attempt.speech[it.id] || {};
    const inp = inputs[it.id] || {};
    const k = answers[it.id];
    const r = scoreInterview({ question: k.q, model: k.model, metrics: sp.metrics, transcript: inp.transcript || sp.transcript || '', seconds: it.seconds, self: inp.self || null });
    items[it.id] = r; scores[it.id] = r.score;
  }
  const full = !attempt.drill;
  const result = full ? scoreSpeaking(scores) : { section: 'speaking', raw: Object.values(scores).reduce((a, b) => a + b, 0), max: Object.keys(scores).length * 5, band: null };
  if (!full) result.adjustedPct = result.max ? (100 * result.raw) / result.max : 0;
  return { items, result };
}

export function scoreWritingAttempt(attempt, test, answers) {
  const w = test.writing;
  const only = attempt.drill ? attempt.drill.type : null;
  const build = !only || only === 'build' ? scoreBuild(test, attempt, answers) : [];
  const email = !only || only === 'email' ? evaluateEmail(attempt.responses['W.email'] || '', w.email, answers['W.email'], null) : null;
  const discussion = !only || only === 'discussion' ? evaluateDiscussion(attempt.responses['W.discussion'] || '', w.discussion, answers['W.discussion'], null) : null;
  const ov = attempt.writingOverride || {};
  const e = typeof ov.email === 'number' ? ov.email : email ? email.score : 0;
  const d = typeof ov.discussion === 'number' ? ov.discussion : discussion ? discussion.score : 0;
  const result = only ? null : scoreWriting(build, e, d);
  return { build, email, discussion, result, emailScore: e, discussionScore: d };
}

/** Recompute every score of an attempt (used at the end of a test and after edits in the review). */
export function computeAttempt(attempt, test, answers) {
  const bands = {};
  const items = [];
  const out = { objective: {}, writing: null, speaking: null };
  for (const sec of ['reading', 'listening']) {
    if (!attempt.sections.includes(sec)) continue;
    if (attempt.drill) {
      const r = scoreDrill(sec, test, attempt, answers);
      out.objective[sec] = r; items.push(...r.items);
    } else {
      const r = scoreObjective(sec, test, attempt, answers);
      out.objective[sec] = r; bands[sec] = r.band; items.push(...r.items);
    }
  }
  if (attempt.sections.includes('writing')) {
    out.writing = scoreWritingAttempt(attempt, test, answers);
    items.push(...out.writing.build);
    if (out.writing.email) items.push({ id: 'W.email', section: 'writing', type: 'email', skill: 'email', topic: '', score5: out.writing.emailScore });
    if (out.writing.discussion) items.push({ id: 'W.discussion', section: 'writing', type: 'discussion', skill: 'discussion', topic: test.writing.discussion.course, score5: out.writing.discussionScore });
    if (out.writing.result) bands.writing = out.writing.result.band;
  }
  if (attempt.sections.includes('speaking')) {
    out.speaking = scoreSpeakingAttempt(attempt, test, answers);
    for (const [id, r] of Object.entries(out.speaking.items)) items.push({ id, section: 'speaking', type: id.includes('repeat') ? 'repeat' : 'interview', skill: id.includes('repeat') ? 'repeat' : 'interview', topic: id.includes('interview') ? test.speaking.interview.topic : '', score5: r.score });
    if (out.speaking.result.band) bands.speaking = out.speaking.result.band;
  }
  const overall = !attempt.drill && attempt.sections.length === 4 ? overallBand(bands) : null;
  return { ...out, bands, overall, items };
}

function scoreDrill(section, test, attempt, answers) {
  // Drills use every set of one task type; scored as accuracy only (no band).
  const fake = { ...attempt, path: { [section]: 'upper' } };
  const all = ['router', 'lower', 'upper'];
  const items = [];
  for (const m of all) {
    const r = scoreObjective(section, { ...test, [section]: { router: test[section][m].filter((s) => s.type === attempt.drill.type), upper: [] } }, fake, answers);
    items.push(...r.items.map((x) => ({ ...x, module: m })));
  }
  const correct = items.filter((i) => i.correct).length;
  return { section, path: 'drill', total: items.length, correct, rawPct: items.length ? (100 * correct) / items.length : 0, band: null, items };
}

function summarize(attempt, test, scored) {
  return {
    id: attempt.id, test: attempt.test, title: test.meta.title, tier: test.meta.tier, mode: attempt.mode, form: attempt.form,
    drill: attempt.drill, sections: attempt.sections, startedAt: attempt.startedAt, finishedAt: attempt.finishedAt,
    bands: scored.bands, overall: scored.overall, path: attempt.path,
    pct: Object.fromEntries(Object.entries(scored.objective).map(([k, v]) => [k, Math.round(v.rawPct)])),
    writing: scored.writing ? { email: scored.writing.email ? scored.writing.emailScore : null, discussion: scored.writing.discussion ? scored.writing.discussionScore : null, build: scored.writing.build.filter((b) => b.correct).length, buildTotal: scored.writing.build.length, emailWords: scored.writing.email ? scored.writing.email.stats.words : null, discWords: scored.writing.discussion ? scored.writing.discussion.stats.words : null } : null,
    speaking: scored.speaking ? speakingSummary(scored.speaking) : null,
    items: scored.items.map((i) => ({ s: i.section, t: i.type, k: i.skill || '', p: i.topic || '', c: i.correct === undefined ? null : i.correct ? 1 : 0, v: i.score5 === undefined ? null : i.score5 })),
  };
}
function speakingSummary(sp) {
  const rep = Object.entries(sp.items).filter(([k]) => k.includes('repeat')).map(([, v]) => v.score);
  const itv = Object.entries(sp.items).filter(([k]) => k.includes('interview')).map(([, v]) => v);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return { repeat: avg(rep), interview: avg(itv.map((v) => v.score)), speakingTime: avg(itv.map((v) => v.stats && v.stats.speakingTime).filter((x) => typeof x === 'number')), pauses: avg(itv.map((v) => v.stats && v.stats.pauses).filter((x) => typeof x === 'number')) };
}

export async function finalizeSession(exam) {
  const s = exam.session;
  const answers = await exam.ensureAnswers();
  const attempt = { ...s, finishedAt: Date.now(), speakingInputs: {} };
  delete attempt.timers; delete attempt.pos; delete attempt.checked; delete attempt.updatedAt;
  const scored = computeAttempt(attempt, exam.test, answers);
  attempt.scored = scored;
  await addAttempt(summarize(attempt, exam.test, scored), attempt);
  await deleteSession(s.id);
  const settings = await getSettings();
  if (settings.autoBackup && store.backend === 'folder') { try { await store.backupToFolder(); } catch { /* not critical */ } }
  return attempt.id;
}

async function rescoreAndSave(attempt, test, answers) {
  attempt.scored = computeAttempt(attempt, test, answers);
  await addAttempt(summarize(attempt, test, attempt.scored), attempt);
}

// ------------------------------------------------------------------------------------------------
// Review page

const LET = ['A', 'B', 'C', 'D'];

export async function renderReview(main, id, tabWanted) {
  const attempt = await getAttempt(id);
  if (!attempt) { mount(main, h('div', { class: 'empty card' }, 'This attempt was not found. It may have been deleted.')); return; }
  const [test, answers, rubrics] = await Promise.all([loadTest(attempt.test), loadAnswers(attempt.test), loadRubrics().catch(() => null)]);
  if (!attempt.scored) attempt.scored = computeAttempt(attempt, test, answers);
  const ctx = { attempt, test, answers, rubrics, main };
  const tabs = ['overview', ...attempt.sections];
  let tab = tabs.includes(tabWanted) ? tabWanted : 'overview';
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div');
  const show = (t) => {
    tab = t;
    mount(tabBar, tabs.map((x) => h('button', { role: 'tab', 'aria-selected': x === t ? 'true' : 'false', onclick: () => { history.replaceState(null, '', `#/review/${id}/${x}`); show(x); } }, x === 'overview' ? 'Score report' : SECTION_LABEL[x])));
    const render = { overview: overviewTab, reading: readingTab, listening: listeningTab, writing: writingTab, speaking: speakingTab }[t];
    mount(body, render(ctx, () => show(tab)));
  };
  const drillName = attempt.drill ? ` · ${TYPE_LABEL[attempt.drill.type]} practice` : '';
  mount(main,
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, `Test ${attempt.test}: ${test.meta.title}`),
      h('p', null, `${fmtDate(attempt.finishedAt)} · ${attempt.mode === 'exam' ? 'Exam mode' : 'Study mode'} · ${attempt.form === 'fixed' ? 'fixed form' : 'adaptive form'}${drillName} · `, tierPill(test.meta.tier))),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/history' }, '← History'), h('button', { class: 'btn', onclick: () => window.print() }, 'Print'))),
    h('p', { class: 'note small' }, 'Select any word in a passage or transcript and choose "Save word" to add it to your vocabulary list.'),
    tabBar, body);
  show(tab);
  main.onmouseup = (e) => saveWordFromSelection(e, { test: attempt.test });
}

function bandCard(label, band, sub) {
  return h('div', { class: 'card stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, band === null || band === undefined ? '–' : fmtBand(band)),
    h('div', { class: 'sub' }, band ? `CEFR ${CEFR[band]}` : '', sub ? h('div', null, sub) : null));
}

function overviewTab(ctx) {
  const { attempt, test } = ctx;
  const sc = attempt.scored;
  const out = h('div', { class: 'stack' });
  if (!attempt.drill) {
    const ob = sc.objective;
    out.append(h('div', { class: 'grid g5' },
      attempt.sections.length === 4 ? h('div', { class: 'card stat', style: { borderColor: 'var(--teal)' } }, h('div', { class: 'label' }, 'Overall (estimate)'), h('div', { class: 'value' }, fmtBand(sc.overall)),
        h('div', { class: 'sub' }, sc.overall ? `CEFR ${CEFR[sc.overall]} · about ${legacyRange(sc.overall)} on the 0–120 scale` : '')) : null,
      attempt.sections.map((sec) => {
        let sub = '';
        if (ob[sec]) sub = `${ob[sec].correct}/${ob[sec].total} correct · ${ob[sec].path} module`;
        if (sec === 'writing' && sc.writing && sc.writing.result) sub = `${sc.writing.result.raw}/20 raw`;
        if (sec === 'speaking' && sc.speaking) sub = `${sc.speaking.result.raw.toFixed(1)}/55 raw`;
        return bandCard(SECTION_LABEL[sec], sc.bands[sec], sub);
      })));
    const ranked = Object.entries(sc.bands).sort((a, b) => b[1] - a[1]);
    if (ranked.length >= 2) out.append(h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'Strongest skill'), h('p', null, `${SECTION_LABEL[ranked[0][0]]} (${fmtBand(ranked[0][1])})`)),
      h('div', { class: 'card' }, h('h3', null, 'Needs most work'), h('p', null, `${SECTION_LABEL[ranked[ranked.length - 1][0]]} (${fmtBand(ranked[ranked.length - 1][1])})`))));
  } else {
    const r = sc.objective[attempt.sections[0]];
    out.append(h('div', { class: 'card stat' }, h('div', { class: 'label' }, 'Practice set result'),
      h('div', { class: 'value' }, r ? `${r.correct}/${r.total}` : attempt.sections[0] === 'writing' ? '' : ''), h('div', { class: 'sub' }, 'Practice sets show accuracy only; band scores are given for full sections.')));
  }
  // Performance by question type and skill
  const objItems = sc.items.filter((i) => i.correct !== undefined && (i.section === 'reading' || i.section === 'listening' || i.type === 'build'));
  if (objItems.length) {
    const byType = tally(objItems, (i) => TYPE_LABEL[i.type]);
    const bySkill = tally(objItems.filter((i) => i.skill && SKILL_LABEL[i.skill]), (i) => SKILL_LABEL[i.skill]);
    out.append(h('div', { class: 'grid g2' }, h('div', { class: 'card' }, h('h3', null, 'Accuracy by question type'), hbars(byType)),
      h('div', { class: 'card' }, h('h3', null, 'Accuracy by skill'), hbars(bySkill))));
  }
  out.append(h('div', { class: 'card' }, h('h3', null, 'What to work on next'), h('ul', null, recommendations(attempt).map((r) => h('li', null, r)))));
  out.append(methodNote(attempt));
  return out;
}

export function hbars(rows) {
  if (!rows.length) return h('p', { class: 'muted' }, 'No data yet.');
  return h('div', null, rows.sort((a, b) => a.pct - b.pct).map((r) => h('div', { class: 'hbar' }, h('span', null, r.key), h('span', { class: 'track' }, h('i', { class: r.pct < 50 ? 'low' : r.pct < 75 ? 'mid' : '', style: { width: Math.max(3, r.pct) + '%' } })), h('span', { class: 'right small' }, `${r.pct}%`, h('div', { class: 'tiny muted' }, `${r.correct}/${r.total}`)))));
}

function recommendations(attempt) {
  const sc = attempt.scored;
  const tips = [];
  const objItems = sc.items.filter((i) => i.correct !== undefined && i.skill && SKILL_LABEL[i.skill]);
  const weakSkills = tally(objItems, (i) => i.skill).filter((x) => x.total >= 3 && x.pct < 65).sort((a, b) => a.pct - b.pct);
  const advice = {
    inference: 'Inference: practise asking "what must be true, given what the text says?" and reject options that go beyond the text.',
    vocabulary: 'Vocabulary in context: reread the sentence with each option in place of the word; choose the one that keeps the meaning, not the one that looks similar.',
    detail: 'Details: locate the exact sentence before answering; correct options usually paraphrase it.',
    main_idea: 'Main idea: summarise each paragraph in a few words, then choose the option that covers all of them.',
    purpose: 'Purpose: ask why the writer or speaker says this (to explain, warn, request, persuade).',
    function: 'Rhetorical function: notice signals such as "for example", "however", "imagine" and ask what the sentence does in the argument.',
    relationship: 'Relationships: track cause and effect, contrast and sequence words.',
    attitude: 'Attitude: listen for tone and evaluative words (fortunately, surprisingly, I doubt).',
    prediction: 'Prediction: the answer is usually stated as an intention ("I\'ll...", "Let me...") near the end.',
    complete_words: 'Complete the Words: read the whole sentence first; check grammar (part of speech, singular/plural, tense) before guessing the word.',
    build_sentence: 'Build a Sentence: find the subject and main verb first, then attach phrases; check question vs statement word order.',
  };
  weakSkills.slice(0, 3).forEach((w) => advice[w.key] && tips.push(advice[w.key] + ` (${w.pct}% correct in this test)`));
  const b = sc.bands;
  if (b.listening !== undefined && b.listening <= 4) tips.push('Listening: use Study mode to replay talks, take brief notes on the main point and examples, then check the transcript.');
  if (sc.writing && sc.writing.email && sc.writing.email.improvements[0]) tips.push('Email: ' + sc.writing.email.improvements[0]);
  if (sc.writing && sc.writing.discussion && sc.writing.discussion.improvements[0]) tips.push('Discussion: ' + sc.writing.discussion.improvements[0]);
  if (sc.speaking) {
    const itv = Object.values(sc.speaking.items).filter((r) => r.stats && r.stats.speakingTime !== undefined);
    if (itv.length && itv.some((r) => r.stats.speakingTime < 30)) tips.push('Interview: aim to speak for at least 35 of the 45 seconds: answer, give a reason, add an example, then close.');
    if (Object.values(sc.speaking.items).some((r) => r.confidence === 'low')) tips.push('Speaking: type or mark what you said on the Speaking tab to turn the low-confidence estimates into reliable feedback.');
  }
  if (!tips.length) tips.push('Strong result. Move on to a harder test tier, or repeat this test in Exam mode under strict timing.');
  return tips;
}

function methodNote(attempt) {
  return h('details', { class: 'acc' }, h('summary', null, 'How these scores were calculated (practice estimate, not an ETS score)'),
    h('div', { class: 'acc-body small' },
      h('p', null, 'Reading and Listening: every administered item is worth one point (each Complete-the-Words blank counts once). Correct answers in the easier lower module count ' + LOWER_WEIGHT + '. The percentage is adjusted for test difficulty (' + Object.entries(TIER_OFFSET).map(([k, v]) => `${TIER_LABEL[k]} ${v > 0 ? '+' : ''}${v}`).join(', ') + ' percentage points) and converted with the table below. A candidate routed to the lower module cannot exceed band ' + LOWER_CAP + '.'),
      h('p', null, 'Routing: with 60% or more correct in Part 1, Part 2 is the upper (harder) module; otherwise the lower module. This is a transparent approximation of multistage adaptive testing, not ETS\'s proprietary algorithm. The fixed form always uses the upper module so that results across tests are comparable.'),
      h('p', null, 'Writing: Build a Sentence (10 × 1) + Email (0–5) + Academic Discussion (0–5) = 20 raw points. Speaking: 7 Listen-and-Repeat + 4 Interview items, each 0–5 = 55 raw points. Writing and Speaking use the rule-based rubrics shown on their tabs; their estimates are less certain than the Reading and Listening scores.'),
      h('p', null, 'Overall: the average of the four section bands, rounded to the nearest half band, as ETS reports it.'),
      h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Adjusted %'), h('th', null, 'Band'), h('th', null, 'CEFR')),
        BAND_TABLE.map(([min, b]) => h('tr', null, h('td', null, `${min}%+`), h('td', null, fmtBand(b)), h('td', null, CEFR[b]))))));
}

// --- Reading / Listening review

function qReview(q, resp, key, num) {
  const ok = resp === key.answer;
  return h('div', { class: 'qpanel', style: { marginTop: '.8rem' } },
    h('div', { class: 'row between' }, h('div', { class: 'qnum' }, `Question ${num} · ${SKILL_LABEL[key.skill] || key.skill}`), h('span', { class: 'pill ' + (ok ? 'ok' : 'bad') }, ok ? 'Correct' : resp === undefined || resp === null ? 'Not answered' : 'Incorrect')),
    h('div', { class: 'qstem' }, q.q),
    h('div', { class: 'opts' }, q.opts.map((o, i) => h('div', { class: 'opt' + (i === key.answer ? ' correct' : i === resp ? ' wrong' : '') }, h('span', { class: 'mark' }, LET[i]), h('span', null, o)))),
    h('div', { class: 'explain' }, h('b', null, 'Explanation: '), key.why));
}

function ctwReview(set, attempt, answers) {
  const p = h('p', { class: 'ctw' });
  let right = 0;
  for (const seg of set.segments) {
    if (seg.t !== undefined) { p.append(seg.t); continue; }
    const k = answers[seg.b], typed = attempt.responses[seg.b] || '';
    const ok = [k.answer, ...(k.alt || [])].some((a) => a.toLowerCase() === (seg.pre + typed).toLowerCase());
    if (ok) right++;
    p.append(h('span', { class: 'gap' }, h('span', { class: 'pre' }, seg.pre), h('input', { disabled: true, value: typed || '', size: seg.n, class: ok ? 'ok' : 'no', style: { width: `calc(${seg.n}ch + ${seg.n * 0.16 + 0.5}em)` } }), ok ? null : h('span', { class: 'fix' }, k.answer)));
  }
  return h('div', { class: 'qpanel' }, h('div', { class: 'row between' }, h('div', { class: 'qnum' }, `Complete the Words · ${set.topic}`), h('span', { class: 'pill' }, `${right}/${set.blanks.length}`)), p,
    h('details', { class: 'acc' }, h('summary', null, 'Why each word fits'), h('div', { class: 'acc-body' }, h('ol', null, set.blanks.map((b) => h('li', null, h('strong', null, answers[b].answer), answers[b].alt && answers[b].alt.length ? ` (also: ${answers[b].alt.join(', ')})` : '', ' — ', answers[b].why))))));
}

function modulesTaken(attempt, section) {
  if (attempt.drill) return ['router', 'lower', 'upper'];
  return ['router', attempt.path[section] || 'upper'];
}

function readingTab(ctx) {
  const { attempt, test, answers } = ctx;
  const out = h('div', { class: 'stack' });
  const r = attempt.scored.objective.reading;
  if (r && !attempt.drill) out.append(routingNote(attempt, 'reading', r));
  let num = 0;
  for (const m of modulesTaken(attempt, 'reading')) {
    const sets = test.reading[m].filter((s) => !attempt.drill || s.type === attempt.drill.type);
    if (!sets.length) continue;
    out.append(h('h2', { class: 'mt' }, m === 'router' ? 'Part 1 (all candidates)' : `Part 2 (${m} module)`));
    for (const set of sets) {
      if (set.type === 'ctw') { out.append(ctwReview(set, attempt, answers)); num += set.blanks.length; continue; }
      const left = set.type === 'daily' ? dailyText(set) : h('div', { dataset: { savewords: '1' } }, h('h3', null, set.title), set.text.split('\n\n').map((t) => h('p', null, t)));
      out.append(h('details', { class: 'acc', open: set.questions.some((q) => attempt.responses[q.id] !== answers[q.id].answer) },
        h('summary', null, `${TYPE_LABEL[set.type]}: ${set.title || set.topic}`, h('span', { class: 'pill' }, `${set.questions.filter((q) => attempt.responses[q.id] === answers[q.id].answer).length}/${set.questions.length}`)),
        h('div', { class: 'acc-body' }, h('div', { class: 'passage', style: { maxHeight: 'none' } }, left), set.questions.map((q) => qReview(q, attempt.responses[q.id], answers[q.id], ++num)))));
    }
  }
  return out;
}

function routingNote(attempt, section, r) {
  const rt = attempt.routing && attempt.routing[section];
  const text = rt && rt.fixed ? 'Fixed form: everyone receives the upper module.'
    : rt ? `Part 1: ${rt.correct}/${rt.total} correct (${Math.round(rt.share * 100)}%). ${rt.share >= 0.6 ? 'At least 60%, so Part 2 was the upper (harder) module.' : 'Below 60%, so Part 2 was the lower (easier) module.'}` : '';
  return h('div', { class: 'note' }, h('strong', null, `Adaptive path: ${r.path} module. `), text, ` Score: ${r.correct}/${r.total} correct, adjusted ${Math.round(r.adjustedPct)}%, band ${fmtBand(r.band)}${r.capped ? ' (capped because of the lower module)' : ''}.`);
}

function listeningTab(ctx) {
  const { attempt, test, answers } = ctx;
  const out = h('div', { class: 'stack' });
  const r = attempt.scored.objective.listening;
  if (r && !attempt.drill) out.append(routingNote(attempt, 'listening', r));
  let num = 0;
  for (const m of modulesTaken(attempt, 'listening')) {
    const sets = test.listening[m].filter((s) => !attempt.drill || s.type === attempt.drill.type);
    if (!sets.length) continue;
    out.append(h('h2', { class: 'mt' }, m === 'router' ? 'Part 1 (all candidates)' : `Part 2 (${m} module)`));
    for (const set of sets) {
      const allOk = set.questions.every((q) => attempt.responses[q.id] === answers[q.id].answer);
      const audio = h('audio', { controls: true, preload: 'none', src: '/' + set.audio, style: { width: '100%' } });
      out.append(h('details', { class: 'acc', open: !allOk },
        h('summary', null, `${TYPE_LABEL[set.type]}${set.context && set.type !== 'lcr' ? ': ' + set.context.replace(/^Listen to (an?|part of an?) /i, '').replace(/\.$/, '') : ''}`, h('span', { class: 'pill ' + (allOk ? 'ok' : 'bad') }, `${set.questions.filter((q) => attempt.responses[q.id] === answers[q.id].answer).length}/${set.questions.length}`)),
        h('div', { class: 'acc-body' }, audio, transcriptBlock(answers[set.id]), set.questions.map((q) => qReview(set.type === 'lcr' ? { ...q, q: 'Choose the best response.' } : q, attempt.responses[q.id], answers[q.id], ++num)))));
    }
  }
  return out;
}

// --- Writing review

function highlight(text, corrections) {
  const box = h('div', { class: 'userresp' });
  let pos = 0;
  for (const c of [...corrections].sort((a, b) => a.index - b.index)) {
    if (c.index < pos) continue;
    box.append(text.slice(pos, c.index));
    box.append(h('mark', { class: 'err', title: `${c.issue} ${c.fix}` }, text.slice(c.index, c.index + c.length)));
    pos = c.index + c.length;
  }
  box.append(text.slice(pos));
  return box;
}

function subscoreTable(ev, rubric) {
  if (!rubric) return null;
  return h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Criterion'), h('th', null, 'What is assessed'), h('th', { class: 'right' }, 'Estimate')),
    rubric.criteria.map((c) => h('tr', null, h('td', null, c.name), h('td', { class: 'small muted' }, c.what), h('td', { class: 'right' }, ev.subscores[c.key] !== undefined && ev.subscores[c.key] !== null ? fmtBand(ev.subscores[c.key]) : '–'))));
}

function essayReview(ctx, kind, rerender) {
  const { attempt, test, answers, rubrics } = ctx;
  const w = attempt.scored.writing;
  const ev = kind === 'email' ? w.email : w.discussion;
  const key = answers[kind === 'email' ? 'W.email' : 'W.discussion'];
  const task = test.writing[kind];
  const text = attempt.responses[kind === 'email' ? 'W.email' : 'W.discussion'] || '';
  const rubric = rubrics && rubrics[kind];
  const ov = (attempt.writingOverride || {})[kind];
  const finalScore = kind === 'email' ? w.emailScore : w.discussionScore;
  const prompt = kind === 'email'
    ? h('div', { class: 'card flat' }, h('p', null, task.scenario), h('ul', null, task.bullets.map((b) => h('li', null, b))))
    : h('div', { class: 'card flat' }, h('p', null, h('strong', null, task.professor + ': '), task.prof_post), task.students.map((s) => h('p', null, h('strong', null, s.name + ': '), s.post)));
  const override = h('select', { onchange: async (e) => {
    attempt.writingOverride = attempt.writingOverride || {};
    if (e.target.value === '') delete attempt.writingOverride[kind]; else attempt.writingOverride[kind] = Number(e.target.value);
    await rescoreAndSave(attempt, test, answers); toast('Score updated.'); rerender();
  } }, h('option', { value: '' }, 'Use the automatic estimate'), [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0].map((v) => h('option', { value: v, selected: ov === v }, `My own rating: ${v}`)));
  return h('div', { class: 'stack' },
    h('div', { class: 'row between' }, h('h2', null, TYPE_LABEL[kind]), h('div', { class: 'row' }, h('span', { class: 'band' }, fmtBand(finalScore)), h('span', { class: 'muted small' }, `/ 5 · estimated level ${ev.level}${typeof ov === 'number' ? ' · your rating' : ''}`))),
    prompt,
    h('div', { class: 'grid g2' },
      h('div', null, h('h3', null, `Your response (${wordCount(text)} words)`), text.trim() ? highlight(text, ev.corrections) : h('p', { class: 'muted' }, 'No response.'), h('p', { class: 'tiny muted' }, 'Highlighted text: possible errors (hover to see the explanation).')),
      h('div', null, h('h3', null, 'Sample answer'), h('div', { class: 'sample', dataset: { savewords: '1' } }, key.sample))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'Strengths'), ev.strengths.length ? h('ul', null, ev.strengths.map((x) => h('li', null, x))) : h('p', { class: 'muted' }, '—'),
        h('h3', { class: 'mt' }, 'How to improve'), h('ul', null, ev.improvements.map((x) => h('li', null, x)))),
      h('div', { class: 'card' }, h('h3', null, 'Why the sample answer works'), h('ul', null, (key.why_effective || []).map((x) => h('li', null, x))),
        kind === 'discussion' && key.structure_tip ? h('p', { class: 'note small' }, h('strong', null, 'Structure: '), key.structure_tip) : null)),
    kind === 'email' && ev.coverage ? h('div', { class: 'card' }, h('h3', null, 'Task coverage'), h('ul', null, ev.coverage.map((c) => h('li', null, h('span', { class: 'pill ' + (c.covered ? 'ok' : 'bad') }, c.covered ? 'covered' : 'missing'), ' ', c.bullet)))) : null,
    h('div', { class: 'card' }, h('h3', null, 'Grammar and mechanics'), ev.corrections.length ? h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'You wrote'), h('th', null, 'Problem'), h('th', null, 'Correction')),
      ev.corrections.map((c) => h('tr', null, h('td', null, h('mark', { class: 'err' }, c.excerpt)), h('td', { class: 'small' }, c.issue), h('td', { class: 'small' }, c.fix)))) : h('p', { class: 'muted' }, 'No common error patterns were detected. The checker recognises frequent learner errors only; compare your sentences with the sample answer for anything subtler.')),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'Sentence structure'), ev.structure.length ? h('ul', null, ev.structure.map((s) => h('li', null, s.issue, ' ', h('span', { class: 'muted' }, s.fix), s.example ? h('div', { class: 'tiny muted' }, s.example) : null))) : h('p', { class: 'muted' }, 'Good variety of sentence length and structure.'),
        h('p', { class: 'small muted mt' }, `${ev.stats.sentences} sentences · average ${ev.stats.avgSentence} words · ${ev.stats.paragraphs} paragraph(s) · linking types: ${Object.keys(ev.stats.connectors).join(', ') || 'none'}`)),
      h('div', { class: 'card' }, h('h3', null, 'Vocabulary'), ev.vocabSuggestions.length ? h('ul', null, ev.vocabSuggestions.map((v) => h('li', null, `"${v.used}" → `, h('em', null, v.alternatives)))) : h('p', { class: 'muted' }, 'No over-used general words found.'),
        h('h4', { class: 'mt' }, kind === 'email' ? 'Useful phrases from the sample' : 'Topic vocabulary'),
        kind === 'email' ? h('ul', null, (key.phrases || []).map((p) => h('li', null, p))) : h('ul', null, (key.vocab || []).map((v) => h('li', null, h('strong', null, v.term), ' — ', v.meaning))))),
    h('div', { class: 'card' }, h('h3', null, 'Common pitfalls in this task'), h('ul', null, (key.pitfalls || []).map((x) => h('li', null, x)))),
    rubric ? h('details', { class: 'acc' }, h('summary', null, 'Rubric and score breakdown'), h('div', { class: 'acc-body stack' }, subscoreTable(ev, rubric),
      h('table', { class: 'tbl' }, rubric.levels.map((l) => h('tr', null, h('td', null, h('strong', null, l.score)), h('td', { class: 'small' }, l.desc)))),
      h('div', { class: 'row' }, h('label', { class: 'small' }, 'Disagree with the estimate? Rate yourself against the rubric: '), override),
      h('p', { class: 'tiny muted' }, 'The automatic estimate is rule-based: it checks task coverage, organisation signals, length, sentence variety, vocabulary range and common error patterns. It cannot judge the quality of ideas the way a trained rater does.'))) : null);
}

function writingTab(ctx, rerender) {
  const { attempt, answers } = ctx;
  const w = attempt.scored.writing;
  const out = h('div', { class: 'stack' });
  if (w.result) out.append(h('div', { class: 'note' }, `Writing raw score ${w.result.raw}/20 (Build a Sentence ${w.result.build}/10 + Email ${fmtBand(w.result.email)} + Discussion ${fmtBand(w.result.discussion)}) → band ${fmtBand(w.result.band)}. Estimate only.`));
  if (w.build.length) {
    out.append(h('h2', null, `Build a Sentence: ${w.build.filter((b) => b.correct).length}/${w.build.length}`));
    ctx.test.writing.build.forEach((b, i) => {
      const k = answers[b.id], r = w.build[i];
      const yours = (r.response || []).map((x) => x || '___').join(' ');
      out.append(h('div', { class: 'qpanel' }, h('div', { class: 'row between' }, h('div', { class: 'qnum' }, `Item ${i + 1} · ${k.focus}`), h('span', { class: 'pill ' + (r.correct ? 'ok' : 'bad') }, r.correct ? 'Correct' : 'Incorrect')),
        h('p', { class: 'muted' }, b.prompt), !r.correct ? h('p', null, 'Your answer: ', h('span', { style: { textDecoration: 'line-through' } }, [b.pre, yours, b.post].filter(Boolean).join(' '))) : null,
        h('p', null, h('strong', null, k.sentence)), h('p', { class: 'small muted' }, k.why)));
    });
  }
  if (w.email) out.append(essayReview(ctx, 'email', rerender));
  if (w.discussion) out.append(essayReview(ctx, 'discussion', rerender));
  return out;
}

// --- Speaking review

function speakingTab(ctx, rerender) {
  const { attempt, test, answers, rubrics } = ctx;
  const sp = attempt.scored.speaking;
  const out = h('div', { class: 'stack' });
  if (sp.result.band) out.append(h('div', { class: 'note' }, `Speaking raw score ${sp.result.raw.toFixed(1)}/55 → band ${fmtBand(sp.result.band)}. Estimate only; see the confidence label on each item.`));
  out.append(h('div', { class: 'note warn small' }, 'How speaking is scored offline: the app measures your timing (speech length, pauses, pace) from the recording. It cannot reliably hear individual words without an online speech service, so for each item you can type what you said, mark the words you missed, or rate yourself with the rubric. Every change re-scores the item.'));
  const inputs = speakingInputs(attempt);
  const save = async () => { await rescoreAndSave(attempt, test, answers); rerender(); };
  const confPill = (c) => h('span', { class: 'pill ' + (c === 'good' ? 'ok' : c === 'low' ? 'warn' : '') }, `confidence: ${c}`);
  const playRec = (id) => attempt.recordings && attempt.recordings[id] ? h('audio', { controls: true, preload: 'none', src: '/recordings/' + attempt.recordings[id] }) : h('span', { class: 'muted small' }, 'No recording.');

  if (sp.items['S.repeat.1']) {
    out.append(h('h2', null, 'Listen and Repeat'), h('p', { class: 'muted' }, test.speaking.repeat.context));
    test.speaking.repeat.items.forEach((it, i) => {
      const r = sp.items[it.id]; const ref = answers[it.id].text; const inp = inputs[it.id] || (inputs[it.id] = {});
      const refWords = words(ref);
      const missed = new Set(inp.missed || []);
      const marker = h('div', { class: 'wordmark' }, refWords.map((w2, wi) => h('button', { 'aria-pressed': missed.has(wi) ? 'true' : 'false', title: 'Click the words you missed or said wrongly',
        onclick: async () => { if (missed.has(wi)) missed.delete(wi); else missed.add(wi); inp.missed = [...missed].sort((a, b) => a - b); delete inp.transcript; await save(); } }, w2)));
      const tr = h('input', { type: 'text', placeholder: 'Or type exactly what you said…', value: inp.transcript || (attempt.speech[it.id] || {}).transcript || '', style: { width: '100%' } });
      const al = (inp.transcript || (attempt.speech[it.id] || {}).transcript) ? alignWords(ref, inp.transcript || attempt.speech[it.id].transcript) : null;
      out.append(h('div', { class: 'qpanel' },
        h('div', { class: 'row between' }, h('div', { class: 'qnum' }, `Sentence ${i + 1}`), h('div', { class: 'row' }, confPill(r.confidence), h('span', { class: 'band' }, fmtBand(r.score)))),
        h('p', { class: 'qstem' }, ref),
        h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Original:'), h('audio', { controls: true, preload: 'none', src: '/' + it.audio }), h('span', { class: 'small muted' }, 'You:'), playRec(it.id)),
        h('p', { class: 'small mt' }, 'Listen to your recording and click each word you missed or changed:'), marker,
        h('div', { class: 'row mt' }, tr, h('button', { class: 'btn sm', onclick: async () => { inp.transcript = tr.value; if (tr.value.trim()) delete inp.missed; await save(); } }, 'Score from text')),
        al ? h('p', { class: 'small' }, 'Comparison: ', al.refWords.map((w2, wi) => h('span', { style: al.matched[wi] ? {} : { color: 'var(--bad)', textDecoration: 'underline' } }, w2 + ' '))) : null,
        h('ul', { class: 'small' }, r.notes.map((n) => h('li', null, n)))));
    });
  }
  if (sp.items['S.interview.1']) {
    out.append(h('h2', { class: 'mt' }, `Take an Interview: ${test.speaking.interview.topic}`));
    test.speaking.interview.items.forEach((it, i) => {
      const r = sp.items[it.id]; const k = answers[it.id]; const inp = inputs[it.id] || (inputs[it.id] = {});
      const asr = (attempt.speech[it.id] || {}).transcript || '';
      const ta = h('textarea', { rows: 4, placeholder: 'Type what you said (listen to your recording). This enables grammar, vocabulary and development feedback.' });
      ta.value = inp.transcript || asr;
      const selfSel = (dim) => h('select', { onchange: async (e) => { inp.self = inp.self || {}; if (e.target.value === '') delete inp.self[dim]; else inp.self[dim] = Number(e.target.value); await save(); } },
        h('option', { value: '' }, '—'), [5, 4, 3, 2, 1, 0].map((v) => h('option', { value: v, selected: inp.self && inp.self[dim] === v }, v)));
      const st = r.stats || {};
      out.append(h('div', { class: 'qpanel' },
        h('div', { class: 'row between' }, h('div', { class: 'qnum' }, `Question ${i + 1} · ${k.function}`), h('div', { class: 'row' }, confPill(r.confidence), h('span', { class: 'band' }, fmtBand(r.score)), h('span', { class: 'small muted' }, r.level))),
        h('p', { class: 'qstem' }, k.q),
        h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Question:'), h('audio', { controls: true, preload: 'none', src: '/' + it.audio }), h('span', { class: 'small muted' }, 'Your answer:'), playRec(it.id)),
        h('div', { class: 'grid g3 mt small' },
          h('div', null, h('strong', null, 'Delivery '), fmtBand(r.subscores.delivery)), h('div', null, h('strong', null, 'Language '), fmtBand(r.subscores.language)), h('div', null, h('strong', null, 'Development '), fmtBand(r.subscores.development))),
        Object.keys(st).length ? h('p', { class: 'small muted' }, [st.speakingTime !== undefined ? `speech ${st.speakingTime}s of 45` : '', st.pauses !== undefined ? `${st.pauses} pauses (longest ${st.longestPause}s)` : '', st.syllableRate ? `≈${st.syllableRate} syllables/s` : '', st.words ? `${st.words} words` : '', st.wordsPerMinute ? `${st.wordsPerMinute} wpm` : '', st.fillers !== undefined ? `${st.fillers} fillers` : ''].filter(Boolean).join(' · ')) : null,
        h('h4', { class: 'mt' }, 'Your transcript', asr && !inp.transcript ? h('span', { class: 'tiny muted' }, ' (from browser speech recognition; correct it if needed)') : null), ta,
        h('div', { class: 'row mt' }, h('button', { class: 'btn sm primary', onclick: async () => { inp.transcript = ta.value; await save(); } }, 'Analyse transcript'),
          h('span', { class: 'small muted' }, 'Self-rating (rubric below) — delivery'), selfSel('delivery'), h('span', { class: 'small muted' }, 'language'), selfSel('language'), h('span', { class: 'small muted' }, 'development'), selfSel('development')),
        h('div', { class: 'grid g2 mt' },
          h('div', null, h('h4', null, 'Strengths'), r.strengths.length ? h('ul', { class: 'small' }, r.strengths.map((x) => h('li', null, x))) : h('p', { class: 'small muted' }, '—')),
          h('div', null, h('h4', null, 'To improve'), h('ul', { class: 'small' }, r.improvements.map((x) => h('li', null, x))))),
        st.vocabSuggestions && st.vocabSuggestions.length ? h('p', { class: 'small' }, h('strong', null, 'Vocabulary: '), st.vocabSuggestions.map((v) => `"${v.used}" → ${v.alternatives}`).join('; ')) : null,
        h('div', { class: 'grid g2 mt' },
          h('div', null, h('h4', null, 'Model answer (good, B2)'), h('div', { class: 'sample', dataset: { savewords: '1' } }, k.model)),
          h('div', null, h('h4', null, 'Stronger answer (C1)'), h('div', { class: 'sample', dataset: { savewords: '1' } }, k.stronger))),
        h('h4', { class: 'mt' }, 'Tips for this question'), h('ul', { class: 'small' }, k.tips.map((t) => h('li', null, t)))));
    });
  }
  if (rubrics) out.append(h('details', { class: 'acc' }, h('summary', null, 'Speaking rubrics'), h('div', { class: 'acc-body grid g2' },
    ['repeat', 'interview'].map((kk) => h('div', null, h('h4', null, rubrics[kk].task), h('table', { class: 'tbl' }, rubrics[kk].levels.map((l) => h('tr', null, h('td', null, h('strong', null, l.score)), h('td', { class: 'small' }, l.desc)))))))));
  return out;
}
