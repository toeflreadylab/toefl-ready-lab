// Small DOM and formatting helpers shared by every module. No dependencies.

/** Create an element: h('div', {class: 'x', onclick: fn}, child, 'text', [more]) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function mount(el, ...children) { clear(el); append(el, children); return el; }
export const $ = (sel, root = document) => root.querySelector(sel);

export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
export function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
export function fmtDay(ts) { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
export function fmtBand(b) { return b === null || b === undefined || Number.isNaN(b) ? '–' : Number(b).toFixed(1); }
export function pct(n, d) { return d ? Math.round((100 * n) / d) : 0; }
export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
export function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
export function words(text) { return (text || '').match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []; }
export function wordCount(text) { return words(text).length; }
export function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; }
export function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

export const TIER_LABEL = {
  intermediate: 'Intermediate', upper_intermediate: 'Upper-intermediate', advanced: 'Advanced', very_advanced: 'Very advanced',
};
export const TIER_CLASS = { intermediate: 't1', upper_intermediate: 't2', advanced: 't3', very_advanced: 't4' };
export const SECTION_LABEL = { reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking' };
export const SECTIONS = ['reading', 'listening', 'writing', 'speaking'];
export const TYPE_LABEL = {
  ctw: 'Complete the Words', daily: 'Read in Daily Life', academic: 'Read an Academic Passage',
  lcr: 'Listen and Choose a Response', conversation: 'Listen to a Conversation',
  announcement: 'Listen to an Announcement', talk: 'Listen to an Academic Talk',
  build: 'Build a Sentence', email: 'Write an Email', discussion: 'Write for an Academic Discussion',
  repeat: 'Listen and Repeat', interview: 'Take an Interview',
};
export const SKILL_LABEL = {
  main_idea: 'Main idea', detail: 'Detail', vocabulary: 'Vocabulary in context', inference: 'Inference',
  purpose: 'Purpose', relationship: 'Relationships between ideas', function: 'Rhetorical function',
  attitude: 'Speaker attitude', prediction: 'Prediction', complete_words: 'Word completion',
  build_sentence: 'Sentence building',
};

export function tierPill(tier) { return h('span', { class: 'pill ' + (TIER_CLASS[tier] || '') }, TIER_LABEL[tier] || tier); }

export function toast(msg, bad = false) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, msg);
  $('#toast-root').append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3200);
}

/** Modal dialog. Resolves with the value of the clicked action (or null on Escape/backdrop). */
export function modal({ title, body, actions = [{ label: 'Close', value: null }], wide = false, dismissable = true }) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    const prev = document.activeElement;
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(null); } };
    const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
      title && h('h2', null, title),
      h('div', { class: 'stack' }, body),
      h('div', { class: 'actions' }, actions.map((a) =>
        h('button', { class: 'btn ' + (a.class || ''), onclick: () => close(typeof a.value === 'function' ? a.value() : a.value) }, a.label))));
    const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back && dismissable) close(null); } }, box);
    root.append(back);
    document.addEventListener('keydown', onKey, true);
    const first = box.querySelector('.actions .btn.primary') || box.querySelector('button, input, select, textarea');
    if (first) first.focus();
  });
}
export function confirmDialog(title, text, okLabel = 'Confirm', danger = false) {
  return modal({ title, body: h('p', null, text), actions: [{ label: 'Cancel', value: false }, { label: okLabel, value: true, class: danger ? 'danger' : 'primary' }] });
}

/** Lightweight markup used by daily-life texts: "# heading", "- bullet", "**bold**", "a | b" table rows. */
export function renderLight(text) {
  const out = h('div');
  const lines = (text || '').split('\n');
  let list = null, table = null;
  const inline = (s) => {
    const span = document.createDocumentFragment();
    s.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) span.append(h('strong', null, part.slice(2, -2)));
      else if (part) span.append(part);
    });
    return span;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) {
      table = null;
      if (!list) { list = h('ul'); out.append(list); }
      list.append(h('li', null, inline(line.slice(2))));
      continue;
    }
    list = null;
    if (line.includes(' | ')) {
      const cells = line.split(' | ').map((c) => c.trim());
      if (!table) { table = h('table'); out.append(table); table.append(h('tr', null, cells.map((c) => h('th', null, inline(c))))); }
      else table.append(h('tr', null, cells.map((c) => h('td', null, inline(c)))));
      continue;
    }
    table = null;
    if (line.startsWith('# ')) out.append(h('h4', null, inline(line.slice(2))));
    else if (line.trim() === '') out.append(h('div', { style: { height: '.4rem' } }));
    else out.append(h('p', null, inline(line)));
  }
  return out;
}

export function download(filename, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.flush = (...a) => { clearTimeout(t); t = null; return fn(...a); };
  return d;
}
