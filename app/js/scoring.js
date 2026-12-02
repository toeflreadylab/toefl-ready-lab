// Scoring model. Everything here is a PRACTICE ESTIMATE, not an official ETS score.
// The method is deliberately simple and fully documented (see Settings > Scoring method and
// documentation/SCORING_METHOD.md) so that every number on screen can be traced.
//
// Reading / Listening
//   1. Each administered item is worth 1 point (each Complete-the-Words blank is one item).
//   2. Path weighting: items answered correctly in the LOWER second-stage module count 0.75,
//      because that module is easier; router and UPPER items count 1.
//   3. adjusted % = 100 * weighted points / items administered, then a difficulty-tier
//      adjustment is added (the same raw result means less on an easier form):
//      intermediate -8, upper-intermediate -4, advanced 0, very advanced +4 percentage points.
//   4. The adjusted % is converted to a band with the table below.
//   5. A candidate routed to the lower module cannot receive more than band 4.5, since the
//      easier module gives no evidence of C1-level comprehension.
// Writing   raw = Build a Sentence (10 x 1) + Email (0-5) + Academic Discussion (0-5), max 20.
// Speaking  raw = 7 Listen-and-Repeat + 4 Interview items, each 0-5, max 55.
//   Writing/Speaking % of the maximum goes through the same band table (no tier adjustment:
//   constructed responses are judged against the rubric in absolute terms).
// Overall   mean of the four section bands, rounded to the nearest half band (as ETS reports).

import { moduleItems, STRUCTURE } from './data.js';

export const BAND_TABLE = [[94, 6], [87, 5.5], [78, 5], [69, 4.5], [59, 4], [48, 3.5], [37, 3], [27, 2.5], [18, 2], [9, 1.5], [0, 1]];
export const TIER_OFFSET = { intermediate: -8, upper_intermediate: -4, advanced: 0, very_advanced: 4 };
export const LOWER_WEIGHT = 0.75;
export const LOWER_CAP = 4.5;
export const CEFR = { 6: 'C2', 5.5: 'C1', 5: 'C1', 4.5: 'B2', 4: 'B2', 3.5: 'B1', 3: 'B1', 2.5: 'A2', 2: 'A2', 1.5: 'A1', 1: 'A1' };
// ETS-published comparison of the 1-6 scale with the former 0-120 total (lower bound of each band).
export const LEGACY_TOTAL = { 6: 114, 5.5: 107, 5: 95, 4.5: 86, 4: 72, 3.5: 58, 3: 44, 2.5: 34, 2: 24, 1.5: 12, 1: 0 };

export function bandFromPercent(p) {
  for (const [min, band] of BAND_TABLE) if (p >= min) return band;
  return 1;
}
export function roundHalf(x) { return Math.floor(x * 2 + 0.5) / 2; }
export function legacyRange(band) {
  const keys = Object.keys(LEGACY_TOTAL).map(Number).sort((a, b) => a - b);
  const i = keys.indexOf(band);
  const lo = LEGACY_TOTAL[band];
  const hi = i < keys.length - 1 ? LEGACY_TOTAL[keys[i + 1]] - 1 : 120;
  return `${lo}–${hi}`;
}

const norm = (s) => (s || '').toString().trim().toLowerCase().replace(/[’`]/g, "'");

export function isCorrect(item, response, key) {
  if (response === undefined || response === null || response === '') return false;
  if (item.type === 'ctw') {
    const typed = norm(response);
    const pre = norm(item.pre);
    const full = pre + typed;
    return [key.answer, ...(key.alt || [])].some((a) => norm(a) === full || norm(a) === typed);
  }
  return Number(response) === key.answer;
}

/** Decide the second-stage module from router performance. */
export function route(section, test, responses, answers) {
  const items = moduleItems(test[section].router).map((it) => withPre(it));
  const correct = items.filter((it) => isCorrect(it, responses[it.id], answers[it.id])).length;
  const share = items.length ? correct / items.length : 0;
  return { path: share >= STRUCTURE[section].routeAt ? 'upper' : 'lower', correct, total: items.length, share };
}

function withPre(it) {
  if (it.type !== 'ctw') return it;
  const seg = it.set.segments.find((s) => s.b === it.id);
  return { ...it, pre: seg ? seg.pre : '' };
}

/** Score Reading or Listening for the modules actually administered. */
export function scoreObjective(section, test, session, answers) {
  const path = session.path[section] || 'upper';
  const items = [];
  for (const module of ['router', path]) {
    for (const raw of moduleItems(test[section][module] || [])) {
      const it = withPre(raw);
      const key = answers[it.id];
      const response = session.responses[it.id];
      items.push({
        id: it.id, section, module, type: it.type, topic: it.set.topic || '', setId: it.set.id,
        skill: key ? key.skill : (it.q ? it.q.skill : ''), response: response === undefined ? null : response,
        correct: key ? isCorrect(it, response, key) : false,
      });
    }
  }
  const total = items.length;
  const correct = items.filter((i) => i.correct).length;
  const weighted = items.reduce((s, i) => s + (i.correct ? (i.module === 'lower' ? LOWER_WEIGHT : 1) : 0), 0);
  const rawPct = total ? (100 * correct) / total : 0;
  const offset = TIER_OFFSET[test.meta.tier] || 0;
  const adjusted = Math.max(0, Math.min(100, (total ? (100 * weighted) / total : 0) + offset));
  let band = bandFromPercent(adjusted);
  const capped = path === 'lower' && band > LOWER_CAP;
  if (capped) band = LOWER_CAP;
  return { section, path, total, correct, rawPct, weighted, tierOffset: offset, adjustedPct: adjusted, band, capped, items };
}

export function scoreBuild(test, session, answers) {
  return test.writing.build.map((b) => {
    const key = answers[b.id];
    const resp = session.responses[b.id] || [];
    const same = (a, c) => a.length === c.length && a.every((x, i) => norm(x) === norm(c[i]));
    const correct = !!key && (same(resp, key.answer) || (key.alt || []).some((a) => same(resp, a)));
    return { id: b.id, section: 'writing', type: 'build', skill: 'build_sentence', topic: key ? key.focus : '', response: resp, correct };
  });
}

export function scoreWriting(buildItems, emailScore, discussionScore) {
  const build = buildItems.filter((i) => i.correct).length;
  const raw = build + (emailScore || 0) + (discussionScore || 0);
  const percent = (100 * raw) / 20;
  return { section: 'writing', build, email: emailScore || 0, discussion: discussionScore || 0, raw, max: 20, adjustedPct: percent, band: bandFromPercent(percent), items: buildItems };
}

export function scoreSpeaking(itemScores) {
  const ids = Object.keys(itemScores);
  const raw = ids.reduce((s, id) => s + (itemScores[id] || 0), 0);
  const percent = (100 * raw) / 55;
  const rep = ids.filter((i) => i.startsWith('S.repeat')).map((i) => itemScores[i]);
  const itv = ids.filter((i) => i.startsWith('S.interview')).map((i) => itemScores[i]);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return { section: 'speaking', raw, max: 55, adjustedPct: percent, band: bandFromPercent(percent), repeatAvg: avg(rep), interviewAvg: avg(itv) };
}

export function overallBand(sectionBands) {
  const v = Object.values(sectionBands).filter((b) => typeof b === 'number');
  if (!v.length) return null;
  return roundHalf(v.reduce((a, b) => a + b, 0) / v.length);
}

/** Group item results for analytics: accuracy by key (type, skill or topic). */
export function tally(items, keyFn) {
  const m = new Map();
  for (const it of items) {
    const k = keyFn(it);
    if (!k) continue;
    const e = m.get(k) || { key: k, correct: 0, total: 0 };
    e.total += 1;
    if (it.correct) e.correct += 1;
    m.set(k, e);
  }
  return [...m.values()].map((e) => ({ ...e, pct: Math.round((100 * e.correct) / e.total) }));
}
