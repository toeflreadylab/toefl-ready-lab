// Dashboard, test list, full mock examination, section practice, analytics, history, settings.

import { h, mount, fmtBand, fmtDate, fmtDay, modal, toast, confirmDialog, download, mean, SECTIONS, SECTION_LABEL, TYPE_LABEL, SKILL_LABEL, TIER_LABEL, TIER_CLASS, tierPill } from './util.js';
import { store, getSettings, saveSettings, getHistory, deleteAttempt, listSessions, deleteSession, DEFAULT_SETTINGS } from './store.js';
import { getIndex } from './data.js';
import { newSession, launch } from './exam.js';
import { CEFR, legacyRange, tally, roundHalf } from './scoring.js';
import { hbars } from './results.js';
import { listMics, Recorder, closeMic, speechRecognitionAvailable } from './recorder.js';

const COLORS = { overall: '#12355b', reading: '#14857a', listening: '#c2410c', writing: '#7c3aed', speaking: '#b8860b' };

// ------------------------------------------------------------------------------------------------
// shared

export async function startDialog(testNo, preset = {}) {
  const [settings, index, sessions] = await Promise.all([getSettings(), getIndex(), listSessions()]);
  const meta = index.find((t) => t.number === testNo);
  if (!meta) { toast('This test is not available yet.', true); return; }
  const existing = sessions.find((s) => s.test === testNo && !s.drill);
  if (existing && !preset.drill) {
    const v = await modal({ title: `Test ${testNo} is in progress`, body: h('p', null, `You started this test on ${fmtDate(existing.startedAt)} (${existing.mode} mode). Completed sections: ${existing.done.map((x) => SECTION_LABEL[x]).join(', ') || 'none'}.`),
      actions: [{ label: 'Cancel', value: null }, { label: 'Discard and start again', value: 'new', class: 'danger' }, { label: 'Resume', value: 'resume', class: 'primary' }] });
    if (v === 'resume') { launch(existing); return; }
    if (v !== 'new') return;
    await deleteSession(existing.id);
  }
  let mode = preset.mode || settings.defaultMode, form = preset.form || settings.defaultForm;
  const secs = new Set(preset.sections || SECTIONS);
  const seg = (opts, get, set) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { 'aria-pressed': get() === v ? 'true' : 'false', onclick: (e) => { set(v); [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', b === e.target ? 'true' : 'false')); } }, l)));
  const ok = await modal({
    title: `Practice Test ${testNo}: ${meta.title}`, wide: true,
    body: [
      h('p', null, tierPill(meta.tier), ' ', h('span', { class: 'muted' }, 'Reading 50 · Listening 47 · Writing 12 · Speaking 11 items · about 90 minutes of testing time.')),
      h('div', { class: 'grid g2' },
        h('div', { class: 'field' }, h('label', null, 'Mode'), seg([['exam', 'Exam mode'], ['study', 'Study mode']], () => mode, (v) => { mode = v; }),
          h('p', { class: 'tiny muted' }, 'Exam: strict timing, no answers or transcripts until you finish. Study: flexible timing, check answers as you go, replay audio, see transcripts.')),
        h('div', { class: 'field' }, h('label', null, 'Form'), seg([['adaptive', 'Adaptive'], ['fixed', 'Fixed']], () => form, (v) => { form = v; }),
          h('p', { class: 'tiny muted' }, 'Adaptive: Part 1 decides whether Part 2 of Reading and Listening is easier or harder (like the real test). Fixed: everyone gets the same harder Part 2, so results are comparable across tests.'))),
      h('div', { class: 'field' }, h('label', null, 'Sections'), h('div', { class: 'row' }, SECTIONS.map((s) => h('label', { class: 'row', style: { gap: '.3rem' } },
        h('input', { type: 'checkbox', checked: secs.has(s), onchange: (e) => (e.target.checked ? secs.add(s) : secs.delete(s)) }), SECTION_LABEL[s]))),
        h('p', { class: 'tiny muted' }, 'An overall score is calculated only when all four sections are taken.')),
      h('p', { class: 'note small' }, 'Use headphones and a microphone for Listening and Speaking. Progress is saved automatically; you can leave and resume at any time.'),
    ],
    actions: [{ label: 'Cancel', value: false }, { label: 'Start test', value: true, class: 'primary' }],
  });
  if (!ok) return;
  const sections = SECTIONS.filter((s) => secs.has(s));
  if (!sections.length) { toast('Choose at least one section.', true); return; }
  launch(newSession({ test: testNo, mode, form, sections }));
}

function statCard(label, value, sub) { return h('div', { class: 'card stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub ? h('div', { class: 'sub' }, sub) : null); }

function lineChart(series, { height = 220, yMin = 1, yMax = 6, step = 0.5 } = {}) {
  const W = 760, H = height, L = 36, R = 12, T = 12, B = 26;
  const n = Math.max(...series.map((s) => s.points.length), 1);
  const x = (i) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + ((yMax - v) * (H - T - B)) / (yMax - yMin);
  const svg = [`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score trend">`];
  for (let v = yMin; v <= yMax + 1e-9; v += step * 2) svg.push(`<line class="axis" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke-dasharray="${v === yMin ? '' : '2 4'}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  const labels = series[0] ? series[0].points.map((p) => p.label) : [];
  labels.forEach((l, i) => { if (n <= 12 || i % Math.ceil(n / 12) === 0) svg.push(`<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${l}</text>`); });
  for (const s of series) {
    const pts = s.points.map((p, i) => (p.v === null || p.v === undefined ? null : [x(i), y(p.v)])).filter(Boolean);
    if (pts.length > 1) svg.push(`<polyline fill="none" stroke="${s.color}" stroke-width="${s.bold ? 3 : 2}" points="${pts.map((p) => p.join(',')).join(' ')}"/>`);
    pts.forEach((p) => svg.push(`<circle cx="${p[0]}" cy="${p[1]}" r="${s.bold ? 4 : 3}" fill="${s.color}"/>`));
  }
  svg.push('</svg>');
  return h('div', null, h('div', { html: svg.join('') }), h('div', { class: 'legend' }, series.map((s) => h('span', null, h('i', { style: { background: s.color } }), s.name))));
}

function fullAttempts(hist) { return hist.filter((a) => !a.drill && a.sections.length === 4 && a.overall); }

function recommendNext(hist, index) {
  const done = new Set(hist.filter((a) => !a.drill).map((a) => a.test));
  const full = fullAttempts(hist);
  const last = full.slice(-3);
  const avg = last.length ? mean(last.map((a) => a.overall)) : null;
  const tier = avg === null ? 'intermediate' : avg < 3.5 ? 'intermediate' : avg < 4.5 ? 'upper_intermediate' : avg < 5.25 ? 'advanced' : 'very_advanced';
  const next = index.find((t) => t.tier === tier && !done.has(t.number)) || index.find((t) => !done.has(t.number)) || index[0];
  const items = hist.slice(-5).flatMap((a) => a.items || []).filter((i) => i.c !== null && i.k && SKILL_LABEL[i.k]);
  const weak = tally(items.map((i) => ({ ...i, correct: !!i.c })), (i) => i.k).filter((x) => x.total >= 4).sort((a, b) => a.pct - b.pct)[0];
  const secAvg = {};
  SECTIONS.forEach((s) => { const v = full.slice(-3).map((a) => a.bands[s]).filter((b) => typeof b === 'number'); if (v.length) secAvg[s] = mean(v); });
  const weakest = Object.entries(secAvg).sort((a, b) => a[1] - b[1])[0];
  return { next, tier, weak, weakest };
}

// ------------------------------------------------------------------------------------------------
// Dashboard

export async function renderDashboard(main) {
  const [hist, index, sessions, settings] = await Promise.all([getHistory(), getIndex(), listSessions(), getSettings()]);
  const full = fullAttempts(hist);
  const last3 = full.slice(-3);
  const est = last3.length ? roundHalf(mean(last3.map((a) => a.overall))) : null;
  const secAvg = (s) => { const v = hist.filter((a) => a.bands && typeof a.bands[s] === 'number').slice(-5).map((a) => a.bands[s]); return v.length ? roundHalf(mean(v)) : null; };
  const rec = recommendNext(hist, index);
  const testsDone = new Set(hist.filter((a) => !a.drill && a.sections.length === 4).map((a) => a.test)).size;
  mount(main,
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, settings.name ? `Welcome back, ${settings.name}` : 'Dashboard'),
      h('p', null, 'TOEFL iBT practice in the January 2026 format: Reading, Listening, Writing and Speaking on the 1–6 band scale. All scores are practice estimates.')),
    h('button', { class: 'btn primary lg', onclick: () => startDialog(rec.next.number) }, `Start Test ${rec.next.number}`)),
    sessions.length ? h('div', { class: 'card', style: { marginBottom: '1rem', borderColor: 'var(--teal)' } }, h('h3', null, 'Unfinished tests'),
      sessions.map((s) => h('div', { class: 'row between', style: { padding: '.3rem 0' } }, h('span', null, `Test ${s.test}${s.drill ? ' · ' + TYPE_LABEL[s.drill.type] + ' practice' : ''} · ${s.mode} mode · saved ${fmtDate(s.updatedAt)}`),
        h('button', { class: 'btn sm primary', onclick: () => launch(s) }, 'Resume')))) : null,
    h('div', { class: 'grid g4' },
      statCard('Full tests completed', testsDone, `of ${index.length} available`),
      statCard('Estimated overall score', est ? fmtBand(est) : '–', est ? `CEFR ${CEFR[est]} · about ${legacyRange(est)} (0–120)` : 'Complete a full test'),
      statCard('Average overall', full.length ? fmtBand(roundHalf(mean(full.map((a) => a.overall)))) : '–', `${full.length} full test(s)`),
      statCard('Practice sessions', hist.length, 'including section practice')),
    h('div', { class: 'grid g4 mt' }, SECTIONS.map((s) => statCard(SECTION_LABEL[s], secAvg(s) ? fmtBand(secAvg(s)) : '–', 'average of last 5'))),
    h('div', { class: 'grid g2 mt' },
      h('div', { class: 'card' }, h('h3', null, 'Progress over time'),
        full.length ? lineChart([{ name: 'Overall', color: COLORS.overall, bold: true, points: full.map((a) => ({ label: fmtDay(a.finishedAt), v: a.overall })) },
          ...SECTIONS.map((s) => ({ name: SECTION_LABEL[s], color: COLORS[s], points: full.map((a) => ({ label: fmtDay(a.finishedAt), v: a.bands[s] })) }))])
          : h('p', { class: 'muted' }, 'Your scores will be plotted here after your first full test.')),
      h('div', { class: 'card' }, h('h3', null, 'Recommended next'),
        h('p', null, h('strong', null, `Practice Test ${rec.next.number}`), ' — ', rec.next.title, ' ', tierPill(rec.next.tier)),
        h('p', { class: 'small muted' }, est ? `Chosen to match your estimated level (${fmtBand(est)}).` : 'Start with an intermediate test to establish your baseline.'),
        rec.weakest ? h('p', null, `Weakest section recently: `, h('strong', null, SECTION_LABEL[rec.weakest[0]]), `. `, h('a', { href: '#/' + rec.weakest[0] }, `Practise ${SECTION_LABEL[rec.weakest[0]]} tasks →`)) : null,
        rec.weak ? h('p', null, 'Most frequent mistakes: ', h('strong', null, SKILL_LABEL[rec.weak.key]), ` questions (${rec.weak.pct}% correct).`) : null,
        h('div', { class: 'row mt' }, h('button', { class: 'btn primary', onclick: () => startDialog(rec.next.number) }, 'Start this test'), h('a', { class: 'btn', href: '#/vocab/review' }, 'Review vocabulary')))),
    h('div', { class: 'card mt' }, h('h3', null, 'Recent results'), hist.length ? historyTable(hist.slice(-6).reverse(), false) : h('p', { class: 'muted' }, 'No results yet.')));
}

// ------------------------------------------------------------------------------------------------
// Practice Tests list

export async function renderTests(main) {
  const [index, hist, sessions] = await Promise.all([getIndex(), getHistory(), listSessions()]);
  const avail = new Map(index.map((t) => [t.number, t]));
  const tierOf = (n) => (avail.get(n)?.tier || (n <= 10 ? 'intermediate' : n <= 25 ? 'upper_intermediate' : n <= 40 ? 'advanced' : 'very_advanced'));
  const total = Math.max(50, ...index.map((t) => t.number));
  const pro = total > 50;
  let filter = '';
  const table = h('tbody');
  const draw = () => {
    mount(table, Array.from({ length: total }, (_, i) => i + 1).filter((n) => !filter || tierOf(n) === filter).map((n) => {
      const t = avail.get(n);
      const att = hist.filter((a) => a.test === n && !a.drill);
      const last = att[att.length - 1];
      const best = att.filter((a) => a.overall).sort((a, b) => b.overall - a.overall)[0];
      const sess = sessions.find((s) => s.test === n && !s.drill);
      const status = sess ? h('span', { class: 'pill warn' }, 'In progress') : att.some((a) => a.sections.length === 4) ? h('span', { class: 'pill ok' }, 'Completed') : att.length ? h('span', { class: 'pill' }, 'Partly done') : h('span', { class: 'pill' }, 'Not started');
      return h('tr', null,
        h('td', null, h('strong', null, n)),
        h('td', null, t ? t.title : h('span', { class: 'muted' }, '—'), n > 50 ? h('span', { class: 'pill ok', style: { marginLeft: '6px' } }, 'Pro') : null),
        h('td', null, tierPill(tierOf(n))),
        h('td', null, t ? status : h('span', { class: 'pill' }, 'Not yet available')),
        h('td', { class: 'small muted' }, t ? 'about 90 min' : ''),
        h('td', null, last ? h('a', { href: '#/review/' + last.id }, last.overall ? fmtBand(last.overall) : 'view') : '–', best && best !== last ? h('span', { class: 'tiny muted' }, ` (best ${fmtBand(best.overall)})`) : null),
        h('td', { class: 'right' }, t ? (sess ? h('button', { class: 'btn sm primary', onclick: () => launch(sess) }, 'Resume') : h('button', { class: 'btn sm' + (att.length ? '' : ' primary'), onclick: () => startDialog(n) }, att.length ? 'Retake' : 'Start')) : null));
    }));
  };
  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Practice Tests'), h('p', null, `${index.length} complete tests available. Tests 1–10 intermediate, 11–25 upper-intermediate, 26–40 advanced, 41–50 very advanced.`,
      pro ? ` Pro Pack tests ${51}–${total} are installed.` : ' Tests 51–60 come with the TOEFL Ready Lab Pro Pack.')),
    h('div', { class: 'seg' }, [['', 'All'], ...Object.entries(TIER_LABEL)].map(([k, l]) => h('button', { 'aria-pressed': filter === k ? 'true' : 'false', onclick: (e) => { filter = k; [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', b === e.target ? 'true' : 'false')); draw(); } }, l)))),
  h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Test', 'Title', 'Difficulty', 'Status', 'Duration', 'Last score', ''].map((x) => h('th', null, x)))), table)));
  draw();
}

// ------------------------------------------------------------------------------------------------
// Full mock examination

export async function renderMock(main) {
  const [index, hist] = await Promise.all([getIndex(), getHistory()]);
  const rec = recommendNext(hist, index);
  const sel = h('select', null, index.map((t) => h('option', { value: t.number, selected: t.number === rec.next.number }, `Test ${t.number}: ${t.title} (${TIER_LABEL[t.tier]})`)));
  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Full Mock Examination'), h('p', null, 'A complete test under real conditions: strict timing, adaptive Reading and Listening, no answers until the end.'))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card stack' }, h('h3', null, 'Start a mock examination'), sel,
        h('div', { class: 'row' }, h('button', { class: 'btn primary lg', onclick: () => startDialog(Number(sel.value), { mode: 'exam', form: 'adaptive' }) }, 'Begin exam')),
        h('p', { class: 'small muted' }, 'Recommended: ', `Test ${rec.next.number}, chosen to match your current level.`)),
      h('div', { class: 'card' }, h('h3', null, 'Test structure (2026 format)'), h('table', { class: 'tbl' },
        h('tr', null, h('th', null, 'Section'), h('th', null, 'Tasks'), h('th', null, 'Items'), h('th', null, 'Time')),
        h('tr', null, h('td', null, 'Reading'), h('td', { class: 'small' }, 'Complete the Words · Read in Daily Life · Read an Academic Passage'), h('td', null, '50'), h('td', null, '≈30 min')),
        h('tr', null, h('td', null, 'Listening'), h('td', { class: 'small' }, 'Choose a Response · Conversation · Announcement · Academic Talk'), h('td', null, '47'), h('td', null, '≈29 min')),
        h('tr', null, h('td', null, 'Writing'), h('td', { class: 'small' }, 'Build a Sentence · Write an Email · Academic Discussion'), h('td', null, '12'), h('td', null, '23 min')),
        h('tr', null, h('td', null, 'Speaking'), h('td', { class: 'small' }, 'Listen and Repeat · Take an Interview'), h('td', null, '11'), h('td', null, '≈8 min'))))),
    h('div', { class: 'card mt' }, h('h3', null, 'Before you begin'), h('ul', null,
      h('li', null, 'Allow about 1 hour 45 minutes including directions. There is no break in the real test.'),
      h('li', null, 'Use headphones and check your microphone (Settings → Microphone).'),
      h('li', null, 'Click "Full screen" in the exam bar to remove distractions. You may take notes on paper.'),
      h('li', null, 'Your progress is saved every few seconds. If something interrupts you, resume from the Practice Tests page.'))));
}

// ------------------------------------------------------------------------------------------------
// Section practice

const PRACTICE = {
  reading: { types: ['ctw', 'daily', 'academic'], blurb: 'Practise one Reading task type at a time, using the tasks from any test. Study mode lets you check each answer immediately.' },
  listening: { types: ['lcr', 'conversation', 'announcement', 'talk'], blurb: 'Practise one Listening task type at a time. Study mode lets you replay recordings and read transcripts.' },
  writing: { types: ['build', 'email', 'discussion'], blurb: 'Practise a Writing task with its real time limit, then compare with the sample answer and detailed feedback.' },
  speaking: { types: ['repeat', 'interview'], blurb: 'Practise Speaking with recording. Listen to yourself, compare with model answers, and track fluency.' },
};

export async function renderPractice(main, section) {
  const [index, hist] = await Promise.all([getIndex(), getHistory()]);
  const cfg = PRACTICE[section];
  const drills = hist.filter((a) => a.drill && a.drill.section === section);
  const items = hist.flatMap((a) => (a.items || []).filter((i) => i.s === section));
  const byType = cfg.types.map((t) => {
    const it = items.filter((i) => i.t === t);
    const obj = it.filter((i) => i.c !== null);
    const sc = it.filter((i) => i.v !== null);
    return { t, n: it.length, pct: obj.length ? Math.round((100 * obj.filter((i) => i.c).length) / obj.length) : null, avg: sc.length ? mean(sc.map((i) => i.v)) : null };
  });
  let mode = 'study';
  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, `${SECTION_LABEL[section]} Practice`), h('p', null, cfg.blurb)),
    h('div', { class: 'seg' }, [['study', 'Study mode'], ['exam', 'Exam mode']].map(([v, l]) => h('button', { 'aria-pressed': mode === v ? 'true' : 'false', onclick: (e) => { mode = v; [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', b === e.target ? 'true' : 'false')); } }, l)))),
  h('div', { class: 'grid ' + (cfg.types.length === 4 ? 'g4' : cfg.types.length === 3 ? 'g3' : 'g2') }, byType.map((x) => {
    const done = new Set(drills.filter((a) => a.drill.type === x.t).map((a) => a.test));
    const sel = h('select', { style: { width: '100%' } }, index.map((t) => h('option', { value: t.number }, `Test ${t.number}${done.has(t.number) ? ' ✓' : ''} · ${TIER_LABEL[t.tier]}`)));
    const firstNew = index.find((t) => !done.has(t.number)); if (firstNew) sel.value = firstNew.number;
    return h('div', { class: 'card stack' }, h('h3', null, TYPE_LABEL[x.t]),
      h('p', { class: 'small muted' }, x.n ? (x.pct !== null ? `Your accuracy: ${x.pct}% over ${x.n} items` : `Your average: ${fmtBand(x.avg)} / 5 over ${x.n} responses`) : 'Not practised yet.'),
      sel, h('button', { class: 'btn primary', onclick: () => launch(newSession({ test: Number(sel.value), mode, form: 'fixed', sections: [section], drill: { section, type: x.t } })) }, 'Start practice'));
  })),
  h('div', { class: 'card mt' }, h('h3', null, 'Or take the whole section'), h('p', { class: 'small muted' }, `Runs the complete ${SECTION_LABEL[section]} section of a test with its official timing${section === 'reading' || section === 'listening' ? ' and adaptive Part 2' : ''}, and gives a band score.`),
    h('div', { class: 'row' }, (() => { const s2 = h('select', null, index.map((t) => h('option', { value: t.number }, `Test ${t.number}: ${t.title}`))); return [s2, h('button', { class: 'btn', onclick: () => startDialog(Number(s2.value), { sections: [section], mode }) }, 'Start section')]; })())),
  drills.length ? h('div', { class: 'card mt' }, h('h3', null, 'Recent practice'), historyTable(drills.slice(-8).reverse(), false)) : null);
}

// ------------------------------------------------------------------------------------------------
// Analytics

export async function renderAnalytics(main) {
  const hist = await getHistory();
  const full = fullAttempts(hist);
  const allItems = hist.flatMap((a) => (a.items || []).map((i) => ({ ...i, at: a.finishedAt })));
  const obj = allItems.filter((i) => i.c !== null).map((i) => ({ ...i, correct: !!i.c }));
  if (!hist.length) { mount(main, h('h1', null, 'Performance Analytics'), h('div', { class: 'card empty' }, 'Complete a test or a practice set to see your analytics.')); return; }
  const half = (arr) => { const k = Math.max(1, Math.floor(arr.length / 2)); return [arr.slice(0, k), arr.slice(-k)]; };
  const trendText = (vals, unit = '') => {
    if (vals.length < 2) return 'Not enough data yet (at least two results needed).';
    const [a, b] = half(vals); const d = mean(b) - mean(a);
    return Math.abs(d) < 0.15 ? `Stable (${mean(a).toFixed(1)} → ${mean(b).toFixed(1)}${unit}).` : d > 0 ? `Improving: ${mean(a).toFixed(1)} → ${mean(b).toFixed(1)}${unit} (earlier vs recent results).` : `Declining: ${mean(a).toFixed(1)} → ${mean(b).toFixed(1)}${unit}. Review the mistakes in your recent tests.`;
  };
  const sectionSeries = (s) => hist.filter((a) => a.bands && typeof a.bands[s] === 'number');
  const listen = sectionSeries('listening');
  const writing = hist.filter((a) => a.writing && (a.writing.email !== null || a.writing.discussion !== null));
  const speak = hist.filter((a) => a.speaking && a.speaking.interview !== null);
  const typeT = tally(obj, (i) => TYPE_LABEL[i.t]);
  const skillT = tally(obj.filter((i) => SKILL_LABEL[i.k]), (i) => SKILL_LABEL[i.k]);
  const topicT = tally(obj.filter((i) => i.p && i.t !== 'lcr'), (i) => i.p).filter((x) => x.total >= 3).sort((a, b) => a.pct - b.pct);
  const mistakes = typeT.map((x) => ({ ...x, wrong: x.total - x.correct })).sort((a, b) => b.wrong - a.wrong);

  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Performance Analytics'), h('p', null, `Based on ${hist.length} session(s), ${full.length} full test(s) and ${obj.length} scored items. All values are practice estimates.`))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'Is my English improving?'), h('p', null, h('strong', null, 'Overall: '), trendText(full.map((a) => a.overall))),
        SECTIONS.map((s) => h('p', { class: 'small', style: { margin: '.2rem 0' } }, h('strong', null, SECTION_LABEL[s] + ': '), trendText(sectionSeries(s).map((a) => a.bands[s]))))),
      h('div', { class: 'card' }, h('h3', null, 'Where most mistakes happen'), mistakes.slice(0, 5).map((m) => h('div', { class: 'row between small', style: { padding: '.2rem 0' } }, h('span', null, m.key), h('span', null, h('strong', null, m.wrong), ` wrong of ${m.total}`))))),
    h('div', { class: 'card mt' }, h('h3', null, 'Band scores over time (full tests)'), full.length ? lineChart([{ name: 'Overall', color: COLORS.overall, bold: true, points: full.map((a) => ({ label: fmtDay(a.finishedAt), v: a.overall })) },
      ...SECTIONS.map((s) => ({ name: SECTION_LABEL[s], color: COLORS[s], points: full.map((a) => ({ label: fmtDay(a.finishedAt), v: a.bands[s] })) }))]) : h('p', { class: 'muted' }, 'No full tests yet.')),
    h('div', { class: 'grid g2 mt' },
      h('div', { class: 'card' }, h('h3', null, 'Accuracy by question type'), hbars(typeT)),
      h('div', { class: 'card' }, h('h3', null, 'Accuracy by skill'), hbars(skillT))),
    h('div', { class: 'grid g3 mt' },
      h('div', { class: 'card' }, h('h3', null, 'Listening'), h('p', { class: 'small' }, trendText(listen.map((a) => a.bands.listening))),
        listen.length ? lineChart([{ name: 'Listening band', color: COLORS.listening, points: listen.map((a) => ({ label: fmtDay(a.finishedAt), v: a.bands.listening })) }], { height: 170 }) : null),
      h('div', { class: 'card' }, h('h3', null, 'Writing effectiveness'), h('p', { class: 'small' }, 'Email and discussion estimates (0–5). ', trendText(writing.map((a) => mean([a.writing.email, a.writing.discussion].filter((x) => x !== null))))),
        writing.length ? lineChart([{ name: 'Email', color: '#7c3aed', points: writing.map((a) => ({ label: fmtDay(a.finishedAt), v: a.writing.email })) }, { name: 'Discussion', color: '#c026d3', points: writing.map((a) => ({ label: fmtDay(a.finishedAt), v: a.writing.discussion })) }], { height: 170, yMin: 0, yMax: 5 }) : null),
      h('div', { class: 'card' }, h('h3', null, 'Speaking fluency'), h('p', { class: 'small' }, 'Average seconds of speech per 45-second interview answer. ', trendText(speak.map((a) => a.speaking.speakingTime).filter((x) => x !== null), ' s')),
        speak.length ? lineChart([{ name: 'Speech time (s)', color: COLORS.speaking, points: speak.map((a) => ({ label: fmtDay(a.finishedAt), v: a.speaking.speakingTime })) }], { height: 170, yMin: 0, yMax: 45, step: 5 }) : null)),
    h('div', { class: 'card mt' }, h('h3', null, 'Topics that cause the most difficulty'), topicT.length ? hbars(topicT.slice(0, 10)) : h('p', { class: 'muted' }, 'Topic statistics appear after a few more tests (at least 3 questions per topic).')));
}

// ------------------------------------------------------------------------------------------------
// History

function historyTable(rows, withActions = true) {
  return h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Date', 'Test', 'Type', 'Mode', 'R', 'L', 'W', 'S', 'Overall', ''].map((x) => h('th', null, x)))),
    h('tbody', null, rows.map((a) => h('tr', null,
      h('td', { class: 'small nowrap' }, fmtDate(a.finishedAt)), h('td', null, `Test ${a.test}`),
      h('td', { class: 'small' }, a.drill ? TYPE_LABEL[a.drill.type] : a.sections.length === 4 ? `Full test (${a.form})` : a.sections.map((s) => SECTION_LABEL[s]).join(', ')),
      h('td', { class: 'small' }, a.mode),
      SECTIONS.map((s) => h('td', null, a.bands && typeof a.bands[s] === 'number' ? fmtBand(a.bands[s]) : a.drill && a.drill.section === s && a.pct && a.pct[s] !== undefined ? a.pct[s] + '%' : '–')),
      h('td', null, a.overall ? h('span', { class: 'band' }, fmtBand(a.overall)) : '–'),
      h('td', { class: 'right nowrap' }, h('a', { class: 'btn sm', href: '#/review/' + a.id }, 'Review'),
        withActions ? h('button', { class: 'btn sm ghost', title: 'Delete', onclick: async () => { if (await confirmDialog('Delete this result?', 'The result and its recordings will be permanently deleted.', 'Delete', true)) { await deleteAttempt(a.id); renderHistory(document.getElementById('main')); } } }, '✕') : null)))));
}

export async function renderHistory(main) {
  const hist = (await getHistory()).slice().reverse();
  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Test History'), h('p', null, 'Every completed test and practice set, stored in the database folder of this application.')),
    h('button', { class: 'btn', onclick: () => {
      const rows = [['date', 'test', 'type', 'mode', 'form', 'reading', 'listening', 'writing', 'speaking', 'overall']].concat(hist.map((a) => [new Date(a.finishedAt).toISOString(), a.test, a.drill ? a.drill.type : a.sections.join('+'), a.mode, a.form, ...SECTIONS.map((s) => (a.bands && a.bands[s]) || ''), a.overall || '']));
      download('toefl_history.csv', rows.map((r) => r.join(',')).join('\n'), 'text/csv');
    } }, 'Export CSV')),
  h('div', { class: 'card' }, hist.length ? historyTable(hist) : h('div', { class: 'empty' }, 'No results yet.')));
}

// ------------------------------------------------------------------------------------------------
// Settings

export async function renderSettings(main) {
  const s = await getSettings();
  const save = async (patch) => { Object.assign(s, patch); await saveSettings(s); toast('Settings saved.'); };
  const mics = await listMics();
  const micSel = h('select', { onchange: (e) => save({ micDeviceId: e.target.value }) }, h('option', { value: '' }, 'System default microphone'), mics.map((m, i) => h('option', { value: m.deviceId, selected: s.micDeviceId === m.deviceId }, m.label || `Microphone ${i + 1}`)));
  const lvl = h('i'); const micMsg = h('span', { class: 'small muted' });
  const backups = await store.listBackups();
  const bkList = h('div');
  const drawBk = (list) => mount(bkList, list.length ? h('table', { class: 'tbl' }, list.slice(0, 10).map((b) => h('tr', null, h('td', { class: 'small' }, b.name), h('td', { class: 'small muted' }, Math.round(b.bytes / 1024) + ' KB'),
    h('td', { class: 'right' }, h('button', { class: 'btn sm', onclick: async () => {
      if (!(await confirmDialog('Restore this backup?', 'Your current history, settings and vocabulary will be replaced by the contents of this backup. A backup of the current state is made first.', 'Restore', true))) return;
      await store.backupToFolder(); await store.importAll(await store.readBackup(b.name)); toast('Backup restored.'); location.reload();
    } }, 'Restore'))))) : h('p', { class: 'muted small' }, 'No backups yet.'));
  drawBk(backups);
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!(await confirmDialog('Import this file?', 'Your current data will be replaced. A backup of the current state is made first.', 'Import', true))) return;
      await store.backupToFolder(); await store.importAll(data); toast('Data imported.'); location.reload();
    } catch (err) { toast('Import failed: ' + err.message, true); }
  } });
  const seg = (opts, cur, onPick) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { 'aria-pressed': cur === v ? 'true' : 'false', onclick: (e) => { [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', b === e.target ? 'true' : 'false')); onPick(v); } }, l)));

  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Settings'))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card stack' }, h('h3', null, 'General'),
        h('div', { class: 'field' }, h('label', null, 'Your name (shown on the dashboard)'), h('input', { type: 'text', value: s.name, onchange: (e) => save({ name: e.target.value.trim() }) })),
        h('div', { class: 'field' }, h('label', null, 'Theme'), seg([['light', 'Light'], ['dark', 'Dark']], s.theme, (v) => save({ theme: v }))),
        h('div', { class: 'field' }, h('label', null, `Text size`), seg([[90, 'Small'], [100, 'Normal'], [112, 'Large'], [125, 'Extra large']], s.fontScale, (v) => save({ fontScale: v }))),
        h('div', { class: 'field' }, h('label', null, 'Default mode for new tests'), seg([['exam', 'Exam'], ['study', 'Study']], s.defaultMode, (v) => save({ defaultMode: v }))),
        h('div', { class: 'field' }, h('label', null, 'Default form'), seg([['adaptive', 'Adaptive'], ['fixed', 'Fixed']], s.defaultForm, (v) => save({ defaultForm: v }))),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.showTimerDigits, onchange: (e) => save({ showTimerDigits: e.target.checked }) }), 'Show the countdown digits (you can also click the timer during a test to hide it)')),
      h('div', { class: 'card stack' }, h('h3', null, 'Microphone and speech'),
        h('div', { class: 'field' }, h('label', null, 'Microphone'), micSel),
        h('div', { class: 'level', style: { margin: 0 } }, lvl),
        h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: async () => {
          const r = new Recorder({ deviceId: s.micDeviceId, onLevel: (v) => { lvl.style.width = Math.round(v * 100) + '%'; } });
          try { await r.start(); micMsg.textContent = 'Speak now (3 seconds)…'; setTimeout(async () => { const out = await r.stop(); closeMic(); lvl.style.width = '0%'; micMsg.textContent = out && out.metrics && !out.metrics.silent ? 'Microphone OK.' : 'Very little sound detected.'; if (out) micMsg.after(h('audio', { controls: true, src: URL.createObjectURL(out.blob) })); }, 3000); }
          catch (e) { micMsg.textContent = e.message; }
        } }, 'Test microphone'), micMsg),
        h('div', { class: 'field' }, h('label', null, 'Automatic transcription of spoken answers'),
          seg([['off', 'Off (fully offline)'], ['browser', 'Browser speech service']], s.speechRecognition, (v) => save({ speechRecognition: v }))),
        h('p', { class: 'small ' + (s.speechRecognition === 'browser' ? 'note warn' : 'muted') }, speechRecognitionAvailable()
          ? 'The browser speech service (Edge/Chrome) sends your voice to Microsoft or Google over the internet to produce a transcript. It is off by default. Without it, speaking is still recorded and timed offline, and you can type or mark what you said in the review for detailed feedback.'
          : 'This browser has no speech recognition. Speaking is recorded and timed offline; type or mark what you said in the review for detailed feedback.'))),
    h('div', { class: 'grid g2 mt' },
      h('div', { class: 'card stack' }, h('h3', null, 'Backup and restore'),
        h('p', { class: 'small muted' }, store.backend === 'folder' ? 'Your data is stored in the "database" folder of the application, so copying the whole TOEFL_IBT_Prep folder copies your progress. Backups are saved in the "backups" folder.' : 'Warning: the local server is not responding, so data is being kept in this browser only. Start the app with START_TOEFL.bat.'),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.autoBackup, onchange: (e) => save({ autoBackup: e.target.checked }) }), 'Make a backup automatically after every completed test'),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { const n = await store.backupToFolder(); toast(n ? 'Backup saved: ' + n : 'Backup failed.', !n); drawBk(await store.listBackups()); } }, 'Back up now'),
          h('button', { class: 'btn', onclick: async () => download(`toefl_backup_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await store.exportAll())) }, 'Export to a file'),
          h('button', { class: 'btn', onclick: () => fileIn.click() }, 'Import from a file'), fileIn),
        h('h4', null, 'Saved backups'), bkList,
        h('p', { class: 'tiny muted' }, 'Voice recordings are kept in database\\recordings and are not included in backup files.')),
      h('div', { class: 'card stack' }, h('h3', null, 'About the scores'),
        h('p', { class: 'small' }, 'This is an independent practice application. It is not affiliated with or endorsed by ETS. TOEFL and TOEFL iBT are registered trademarks of ETS. All questions, passages and recordings are original.'),
        h('p', { class: 'small' }, 'Scores are reported on the 1–6 scale in half-band steps used by the TOEFL iBT since January 21, 2026. Reading and Listening are scored from your answers; Writing and Speaking are estimated with transparent rules. None of these are official ETS scores. The full method is shown at the bottom of every score report and in documentation\\SCORING_METHOD.md.'),
        h('h4', null, 'Reset'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!(await confirmDialog('Delete all progress?', 'All results, unfinished tests, saved words and settings will be permanently deleted. A backup is made first.', 'Delete everything', true))) return;
          await store.backupToFolder(); for (const k of await store.keys()) await store.del(k); toast('All progress deleted.'); location.hash = '#/'; location.reload();
        } }, 'Delete all progress'),
        h('h4', null, 'Close the application'),
        h('button', { class: 'btn', onclick: async () => { await store.shutdownServer(); mount(document.body, h('div', { class: 'boot' }, h('div', { class: 'boot-card' }, h('div', { class: 'boot-logo' }, 'TOEFL iBT Prep'), h('p', null, 'The application has stopped. You can close this window.')))); } }, 'Stop the local server'))));
}

export { DEFAULT_SETTINGS };
