// Vocabulary builder: browse the core bank and the words from each test, save words from any
// passage or transcript, and review them with spaced repetition (SM-2, the algorithm used by
// most flashcard programs).

import { h, mount, toast, modal, uid, fmtDay, debounce } from './util.js';
import { store } from './store.js';
import { loadVocabulary } from './data.js';

const CAT_LABEL = { academic: 'Academic words', campus: 'Campus expressions', collocation: 'Collocations', phrasal: 'Phrasal verbs', transition: 'Transitions', formal_informal: 'Formal vs informal', test: 'Words from the tests', saved: 'My saved words' };
const DAY = 86400000;

export async function getVocabState() { return (await store.get('vocab', null)) || { cards: {}, saved: [] }; }
async function setVocabState(v) { await store.set('vocab', v); }

/** All entries: core bank + test words + saved words, keyed by lower-case word. */
export async function allEntries() {
  const { core, tests } = await loadVocabulary();
  const st = await getVocabState();
  const map = new Map();
  core.forEach((e) => map.set(e.word.toLowerCase(), { ...e }));
  tests.forEach((e) => { const k = e.word.toLowerCase(); if (!map.has(k)) map.set(k, { ...e, cat: 'test', tests: [e.test] }); else { const x = map.get(k); x.tests = [...(x.tests || []), e.test]; } });
  st.saved.forEach((e) => { const k = e.word.toLowerCase(); if (!map.has(k)) map.set(k, { ...e, cat: 'saved' }); else map.get(k).savedNote = e; });
  return { entries: [...map.values()], state: st };
}

// --- SM-2 ---------------------------------------------------------------------------------
function schedule(card, grade) {
  // grade: 0 again, 3 hard, 4 good, 5 easy
  const c = { ease: 2.5, interval: 0, reps: 0, lapses: 0, ...card };
  if (grade < 3) { c.reps = 0; c.lapses += 1; c.interval = 0; c.due = Date.now() + 10 * 60000; }
  else {
    c.reps += 1;
    c.interval = c.reps === 1 ? 1 : c.reps === 2 ? (grade === 5 ? 4 : 3) : Math.round(c.interval * c.ease * (grade === 3 ? 0.8 : grade === 5 ? 1.3 : 1));
    c.ease = Math.max(1.3, c.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
    c.due = Date.now() + c.interval * DAY;
  }
  c.last = Date.now();
  return c;
}

export async function addToStudy(word) {
  const st = await getVocabState();
  const k = word.toLowerCase();
  if (!st.cards[k]) { st.cards[k] = { due: Date.now(), ease: 2.5, interval: 0, reps: 0, lapses: 0, added: Date.now() }; await setVocabState(st); return true; }
  return false;
}

// --- Save a word from a selection --------------------------------------------------------------
let pop = null;
export function saveWordFromSelection(e, meta) {
  if (pop) { pop.remove(); pop = null; }
  const sel = window.getSelection();
  const text = sel ? sel.toString().trim() : '';
  if (!text || text.length > 40 || text.split(/\s+/).length > 4 || !/[A-Za-z]/.test(text)) return;
  const node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  if (!node || !node.closest('[data-savewords], .passage, .transcript, .sample, .daily')) return;
  const sentence = (node.textContent || '').split(/(?<=[.!?])\s+/).find((s) => s.includes(text)) || '';
  const r = sel.getRangeAt(0).getBoundingClientRect();
  pop = h('div', { class: 'savepop', style: { left: (r.left + window.scrollX) + 'px', top: (r.bottom + window.scrollY + 6) + 'px' } },
    h('button', { class: 'btn sm primary', onmousedown: (ev) => ev.preventDefault(), onclick: async () => { pop.remove(); pop = null; await saveWord(text, sentence, meta); } }, `Save "${text}"`));
  document.body.append(pop);
  setTimeout(() => { const off = (ev) => { if (pop && !pop.contains(ev.target)) { pop.remove(); pop = null; } document.removeEventListener('mousedown', off); }; document.addEventListener('mousedown', off); }, 0);
}

export async function saveWord(word, context, meta = {}) {
  const w = word.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const { entries } = await allEntries();
  const known = entries.find((e) => e.word.toLowerCase() === w.toLowerCase());
  const def = h('input', { type: 'text', placeholder: 'Meaning (optional)', value: known ? known.def : '', style: { width: '100%' } });
  const fa = h('input', { type: 'text', placeholder: 'Persian meaning (optional)', value: known ? known.fa || '' : '', dir: 'auto', style: { width: '100%' } });
  const ok = await modal({ title: `Save "${w}"`, body: [
    context ? h('p', { class: 'muted' }, '“', context, '”') : null,
    known ? h('p', { class: 'note small' }, 'This word is in the app\'s vocabulary bank; its definition was filled in for you.') : null,
    h('div', { class: 'field' }, h('label', null, 'Meaning'), def), h('div', { class: 'field' }, h('label', null, 'Persian'), fa)],
  actions: [{ label: 'Cancel', value: false }, { label: 'Save to my words', value: true, class: 'primary' }] });
  if (!ok) return;
  const st = await getVocabState();
  st.saved = st.saved.filter((x) => x.word.toLowerCase() !== w.toLowerCase());
  st.saved.push({ word: w, def: def.value.trim(), fa: fa.value.trim(), example: context, test: meta.test || null, added: Date.now(), pos: known ? known.pos : '', ipa: known ? known.ipa : '', syn: known ? known.syn : [], colloc: known ? known.colloc : [] });
  const k = w.toLowerCase();
  if (!st.cards[k]) st.cards[k] = { due: Date.now(), ease: 2.5, interval: 0, reps: 0, lapses: 0, added: Date.now() };
  await setVocabState(st);
  toast(`"${w}" saved and added to your review queue.`);
}

// --- Speech (optional, uses voices installed in Windows; offline) ---------------------------------
function say(text) {
  try {
    const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /en-US/i.test(x.lang) && !/online/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* not available */ }
}

function entryCard(e, state, refresh) {
  const k = e.word.toLowerCase();
  const inStudy = !!state.cards[k];
  return h('div', { class: 'card flat' },
    h('div', { class: 'row between' }, h('div', null, h('strong', { style: { fontSize: '1.08rem' } }, e.word), ' ', h('span', { class: 'muted small' }, [e.pos, e.ipa].filter(Boolean).join(' · ')),
      e.level ? h('span', { class: 'pill', style: { marginLeft: '.4rem' } }, e.level) : null),
    h('div', { class: 'row' }, h('button', { class: 'btn sm ghost', title: 'Pronounce (Windows voice)', onclick: () => say(e.word) }, '🔊'),
      h('button', { class: 'btn sm' + (inStudy ? '' : ' primary'), disabled: inStudy, onclick: async () => { await addToStudy(e.word); toast('Added to review.'); refresh(); } }, inStudy ? 'In review' : '+ Review'))),
    e.def ? h('p', { style: { margin: '.3rem 0' } }, e.def) : null,
    e.informal ? h('p', { class: 'small' }, h('span', { class: 'pill warn' }, 'informal'), ' ', e.informal, ' → ', h('span', { class: 'pill ok' }, 'formal'), ' ', e.word) : null,
    e.example ? h('p', { class: 'small muted', style: { margin: '.2rem 0' } }, h('em', null, e.example)) : null,
    e.fa ? h('p', { class: 'small', dir: 'rtl', style: { margin: '.2rem 0', textAlign: 'right' } }, e.fa) : null,
    (e.syn && e.syn.length) || (e.colloc && e.colloc.length) ? h('p', { class: 'tiny muted', style: { margin: 0 } }, e.syn && e.syn.length ? `Synonyms: ${e.syn.join(', ')}. ` : '', e.colloc && e.colloc.length ? `Collocations: ${e.colloc.join(', ')}.` : '') : null,
    e.tests ? h('p', { class: 'tiny faint', style: { margin: 0 } }, 'Appears in test ' + [...new Set(e.tests)].join(', ')) : null);
}

export async function renderVocab(main, sub) {
  const { entries, state } = await allEntries();
  const due = Object.entries(state.cards).filter(([, c]) => c.due <= Date.now());
  const refresh = () => renderVocab(main, sub);
  const tabs = h('div', { class: 'tabs' }, [['browse', 'Browse'], ['review', `Review (${due.length} due)`], ['saved', `My saved words (${state.saved.length})`]].map(([k, l]) =>
    h('button', { 'aria-selected': (sub || 'browse') === k ? 'true' : 'false', onclick: () => { location.hash = '#/vocab/' + k; } }, l)));
  const body = h('div');
  mount(main, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Vocabulary Builder'),
    h('p', null, `${entries.length} entries: academic words, campus expressions, collocations, phrasal verbs, transitions, formal/informal pairs, and the key words of every practice test, each with definition, example, synonyms, collocations and Persian translation.`))),
  h('div', { class: 'grid g4' },
    stat('In review', Object.keys(state.cards).length), stat('Due now', due.length), stat('Learned (interval ≥ 21 days)', Object.values(state.cards).filter((c) => c.interval >= 21).length), stat('Saved by you', state.saved.length)),
  h('div', { class: 'mt' }), tabs, body);

  if ((sub || 'browse') === 'review') return renderReview(body, entries, state, refresh);
  const list = sub === 'saved' ? entries.filter((e) => e.cat === 'saved' || e.savedNote) : entries;
  const q = h('input', { type: 'search', placeholder: 'Search words, meanings or Persian…', style: { minWidth: '260px' } });
  const cat = h('select', null, h('option', { value: '' }, 'All categories'), Object.entries(CAT_LABEL).map(([k, l]) => h('option', { value: k }, l)));
  const lvl = h('select', null, h('option', { value: '' }, 'All levels'), ['A2', 'B1', 'B2', 'C1', 'C2'].map((l) => h('option', { value: l }, l)));
  const grid = h('div', { class: 'grid g2 mt' });
  const count = h('span', { class: 'muted small' });
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const res = list.filter((e) => (!cat.value || e.cat === cat.value) && (!lvl.value || e.level === lvl.value) &&
      (!t || e.word.toLowerCase().includes(t) || (e.def || '').toLowerCase().includes(t) || (e.fa || '').includes(t)));
    count.textContent = `${res.length} shown`;
    mount(grid, res.slice(0, 200).map((e) => entryCard(e, state, refresh)));
    if (res.length > 200) grid.append(h('p', { class: 'muted' }, 'Showing the first 200. Refine the search to see more.'));
    if (!res.length) grid.append(h('div', { class: 'empty' }, sub === 'saved' ? 'You have not saved any words yet. Select a word in a reading passage, transcript or sample answer and choose "Save".' : 'No matches.'));
  };
  q.oninput = debounce(draw, 150); cat.onchange = draw; lvl.onchange = draw;
  const addAll = h('button', { class: 'btn sm', onclick: async () => {
    const st = await getVocabState(); let n = 0;
    for (const e of list.filter((x) => (!cat.value || x.cat === cat.value) && (!lvl.value || x.level === lvl.value))) { const k = e.word.toLowerCase(); if (!st.cards[k]) { st.cards[k] = { due: Date.now() + n * 1000, ease: 2.5, interval: 0, reps: 0, lapses: 0, added: Date.now() }; n++; } }
    await setVocabState(st); toast(`${n} words added to review.`); refresh();
  } }, 'Add all shown to review');
  mount(body, h('div', { class: 'row' }, q, cat, lvl, count, h('div', { class: 'grow' }), addAll), grid);
  draw();
}

function stat(label, v) { return h('div', { class: 'card stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, v)); }

function renderReview(body, entries, state, refresh) {
  const byWord = new Map(entries.map((e) => [e.word.toLowerCase(), e]));
  const queue = Object.entries(state.cards).filter(([, c]) => c.due <= Date.now()).sort((a, b) => a[1].due - b[1].due).map(([k]) => k).filter((k) => byWord.has(k));
  if (!queue.length) {
    const next = Object.values(state.cards).map((c) => c.due).sort((a, b) => a - b)[0];
    mount(body, h('div', { class: 'card empty' }, h('h2', null, 'Nothing to review right now'),
      h('p', null, Object.keys(state.cards).length ? `Next review: ${fmtDay(next)}.` : 'Add words with "+ Review" on the Browse tab, or save words while you study.'),
      h('a', { class: 'btn primary', href: '#/vocab/browse' }, 'Browse vocabulary')));
    return;
  }
  let i = 0, shown = false, reviewed = 0;
  const draw = () => {
    if (i >= queue.length) { mount(body, h('div', { class: 'card empty' }, h('h2', null, `Session complete: ${reviewed} cards reviewed`), h('button', { class: 'btn primary', onclick: refresh }, 'Done'))); return; }
    const e = byWord.get(queue[i]);
    const front = h('div', null, h('div', { class: 'word' }, e.word), h('div', { class: 'ipa' }, [e.pos, e.ipa].filter(Boolean).join(' · ')),
      h('button', { class: 'btn sm ghost', onclick: () => say(e.word) }, '🔊 Pronounce'));
    const back = shown ? h('div', { class: 'mt' }, h('p', { style: { fontSize: '1.1rem' } }, e.def || '(no definition saved)'), e.fa ? h('div', { class: 'fa' }, e.fa) : null,
      e.example ? h('p', { class: 'muted' }, h('em', null, e.example)) : null, e.syn && e.syn.length ? h('p', { class: 'small' }, 'Synonyms: ' + e.syn.join(', ')) : null,
      e.colloc && e.colloc.length ? h('p', { class: 'small' }, 'Collocations: ' + e.colloc.join(', ')) : null) : null;
    const grade = async (g) => { const st = await getVocabState(); st.cards[queue[i]] = schedule(st.cards[queue[i]], g); await setVocabState(st); state.cards = st.cards; reviewed++; i++; shown = false; draw(); };
    mount(body, h('div', { class: 'card flash' }, h('p', { class: 'tiny muted' }, `Card ${i + 1} of ${queue.length}`), front, back,
      h('div', { class: 'row mt', style: { justifyContent: 'center' } }, shown ? [
        h('button', { class: 'btn danger', onclick: () => grade(0) }, 'Again'), h('button', { class: 'btn', onclick: () => grade(3) }, 'Hard'),
        h('button', { class: 'btn primary', onclick: () => grade(4) }, 'Good'), h('button', { class: 'btn', onclick: () => grade(5) }, 'Easy')]
        : h('button', { class: 'btn primary lg', onclick: () => { shown = true; draw(); } }, 'Show meaning')),
      h('p', { class: 'tiny muted mt' }, 'Try to recall the meaning and use the word in a sentence before you reveal it. Keys: space = show, 1–4 = grade.')));
  };
  const onKey = (ev) => {
    if (!document.body.contains(body)) { document.removeEventListener('keydown', onKey); return; }
    if (ev.key === ' ' && !shown) { ev.preventDefault(); shown = true; draw(); }
    else if (shown && '1234'.includes(ev.key)) body.querySelectorAll('.row.mt .btn')[Number(ev.key) - 1].click();
  };
  document.addEventListener('keydown', onKey);
  draw();
}
