// Loads test content. Content files (reading/listening/writing/speaking) never contain answers;
// answers.json is requested only after a section is submitted, or in Study Mode.

const cache = new Map();

async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
    return r.json();
  });
  cache.set(url, p);
  try { return await p; } catch (e) { cache.delete(url); throw e; }
}

const dir = (n) => `/data/tests/test_${String(n).padStart(3, '0')}`;

export async function getIndex() { return (await getJson('/data/index.json')).tests; }

export async function loadTest(n) {
  const [meta, reading, listening, writing, speaking, audio] = await Promise.all([
    getJson(`${dir(n)}/meta.json`), getJson(`${dir(n)}/reading.json`), getJson(`${dir(n)}/listening.json`),
    getJson(`${dir(n)}/writing.json`), getJson(`${dir(n)}/speaking.json`),
    getJson(`${dir(n)}/audio.json`).catch(() => ({})),
  ]);
  return { n, meta, reading, listening, writing, speaking, audio };
}

export async function loadAnswers(n) { return getJson(`${dir(n)}/answers.json`); }

export async function loadVocabulary() {
  const [core, tests] = await Promise.all([
    getJson('/data/vocabulary/core.json').catch(() => []),
    getJson('/data/vocabulary/test_words.json').catch(() => []),
  ]);
  return { core, tests };
}
export async function loadRubrics() { return getJson('/data/rubrics/rubrics.json'); }

/** Section structure shared by the exam engine, scoring and analytics. */
export const STRUCTURE = {
  reading: { routerMin: 20, stage2Min: 9, routeAt: 0.6 },
  listening: { routerMin: 18, lowerMin: 7, upperMin: 11, routeAt: 0.6 },
  writing: { buildSec: 360, emailSec: 420, discussionSec: 600 },
  speaking: { interviewSec: 45 },
};

/** Flat list of scorable item ids in a reading/listening module. */
export function moduleItems(sets) {
  const out = [];
  for (const s of sets) {
    if (s.type === 'ctw') s.blanks.forEach((b) => out.push({ id: b, set: s, type: 'ctw' }));
    else s.questions.forEach((q) => out.push({ id: q.id, set: s, type: s.type, q }));
  }
  return out;
}
