// Speaking evaluation: estimates on the official 0-5 item scale. Not ETS scores.
//
// Evidence used, in order of reliability:
//   1. Acoustic measurements made locally from the recording (always available): how long you
//      spoke, pauses, estimated syllable rate.
//   2. The words you said - from a transcript (typed by you, or from the browser's optional
//      online speech recognition) or, for Listen and Repeat, from marking the words you missed.
//   3. Your own rating against the rubric descriptors (for what a program cannot hear, such as
//      individual sounds and intonation).
// Each result reports its confidence so that a number is never presented as more than it is.

import { words, clamp, mean } from './util.js';
import { analyzeText, levelFor } from './eval-writing.js';

const FILLERS = /\b(um+|uh+|er+|erm+|ah+|hmm+|you know|i mean|kind of|sort of|like,)\b/gi;
const half = (x) => Math.round(clamp(x, 0, 5) * 2) / 2;
const normWord = (w) => w.toLowerCase().replace(/[^a-z0-9']/g, '').replace(/'s$/, '');

/** Longest-common-subsequence alignment of reference and spoken words. */
export function alignWords(refText, hypText) {
  const ref = words(refText).map(normWord).filter(Boolean);
  const hyp = words(hypText).map(normWord).filter(Boolean);
  const n = ref.length, m = hyp.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = ref[i] === hyp[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const matched = new Array(n).fill(false);
  const extra = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (ref[i] === hyp[j]) { matched[i] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else { extra.push(hyp[j]); j++; }
  }
  while (j < m) extra.push(hyp[j++]);
  const hits = matched.filter(Boolean).length;
  return { refWords: words(refText), matched, hits, total: n, accuracy: n ? hits / n : 0, extra };
}

function deliveryFromAudio(m, expectedSpeech) {
  // 0-5 from timing only. expectedSpeech = seconds of speech a fluent speaker would need.
  if (!m || m.silent) return { score: 0, notes: ['No speech was detected in the recording.'] };
  const notes = [];
  let s = 5;
  if (m.start > 2.5) { s -= 0.5; notes.push(`You started speaking after ${m.start.toFixed(1)} s. Begin within about one second of the beep.`); }
  if (m.longPauses >= 1) { s -= Math.min(1.5, 0.5 * m.longPauses); notes.push(`${m.longPauses} long pause(s) of a second or more (longest ${m.longestPause.toFixed(1)} s) interrupted the flow.`); }
  else if (m.pauses >= 4) { s -= 0.5; notes.push('Several short hesitations were detected. Try to speak in complete phrases.'); }
  if (m.phonation < 0.6) { s -= 0.75; notes.push('A large part of your speaking time was silence.'); }
  if (m.rate && m.rate < 2.6) { s -= 0.5; notes.push('Your speaking rate was slow. Aim for a steady, natural pace rather than word-by-word delivery.'); }
  if (m.rate > 6.2) { s -= 0.25; notes.push('Your speaking rate was very fast, which can reduce clarity.'); }
  if (expectedSpeech && m.speech < expectedSpeech * 0.55) { s -= 1; notes.push('The response was much shorter than expected.'); }
  if (!notes.length) notes.push('Timing was fluent: prompt start, steady pace and no long pauses.');
  return { score: clamp(s, 0, 5), notes };
}

/**
 * Listen and Repeat item.
 * input: { text, refSeconds, metrics, transcript, missed: [word indexes marked by the user] | null, selfRating: 0..5 | null }
 */
export function scoreRepeat(input) {
  const { text, metrics, transcript, missed, selfRating } = input;
  const ref = words(text);
  if (!metrics || metrics.silent) {
    if (!transcript && !missed) return { score: 0, confidence: 'measured', accuracy: 0, missedWords: ref, notes: ['No speech was detected.'], subscores: { accuracy: 0, fluency: 0 }, source: 'audio' };
  }
  let accuracy = null, missedWords = [], source = 'audio';
  if (transcript && transcript.trim()) {
    const a = alignWords(text, transcript);
    accuracy = a.accuracy; missedWords = a.refWords.filter((_, i) => !a.matched[i]); source = 'transcript';
  } else if (Array.isArray(missed)) {
    accuracy = ref.length ? (ref.length - missed.length) / ref.length : 0;
    missedWords = missed.map((i) => ref[i]); source = 'self-marked';
  }
  const expected = ref.length * 0.33;
  const del = deliveryFromAudio(metrics, expected);
  let acc5;
  if (accuracy === null) {
    // No word evidence: completeness is inferred from how much speech there was. Low confidence.
    const ratio = metrics && expected ? clamp(metrics.syllables / Math.max(1, syllablesIn(text)), 0, 1.3) : 0;
    acc5 = ratio >= 0.85 && ratio <= 1.25 ? 4 : ratio >= 0.65 ? 3 : ratio >= 0.4 ? 2 : ratio > 0 ? 1 : 0;
  } else {
    acc5 = accuracy >= 0.999 ? 5 : accuracy >= 0.9 ? 4.25 : accuracy >= 0.8 ? 3.5 : accuracy >= 0.65 ? 2.75 : accuracy >= 0.45 ? 2 : accuracy >= 0.2 ? 1 : 0.5;
  }
  let score = 0.7 * acc5 + 0.3 * del.score;
  if (typeof selfRating === 'number') score = 0.75 * score + 0.25 * selfRating;
  if (accuracy !== null && accuracy < 0.5) score = Math.min(score, 2.5);
  const notes = [...del.notes];
  if (accuracy !== null) {
    if (missedWords.length === 0) notes.unshift('Every word of the sentence was reproduced.');
    else notes.unshift(`${missedWords.length} of ${ref.length} words were missed or changed: ${missedWords.join(', ')}.`);
  } else notes.unshift('No transcript was available, so completeness was estimated from the amount of speech only. Mark the words you missed (or type what you said) for a reliable score.');
  return {
    score: half(score), confidence: accuracy === null ? 'low' : source === 'transcript' ? 'good' : 'self-reported',
    accuracy, missedWords, notes, subscores: { accuracy: half(acc5), fluency: half(del.score) }, source,
  };
}

export function syllablesIn(text) {
  return words(text).reduce((s, w) => {
    const v = w.toLowerCase().replace(/[^a-z]/g, '').replace(/e$/, '').match(/[aeiouy]+/g);
    return s + Math.max(1, v ? v.length : 1);
  }, 0);
}

/**
 * Interview item.
 * input: { question, model, metrics, transcript, seconds, self: {delivery, language, development} | null }
 */
export function scoreInterview(input) {
  const { question, model, metrics, transcript, seconds = 45, self } = input;
  const hasText = !!(transcript && words(transcript).length >= 3);
  if ((!metrics || metrics.silent) && !hasText) {
    return { score: 0, confidence: 'measured', level: '–', subscores: { delivery: 0, language: 0, development: 0 }, strengths: [], improvements: ['No speech was detected for this question.'], stats: {} };
  }
  const del = deliveryFromAudio(metrics, seconds * 0.62);
  const strengths = [], improvements = [];
  let delivery = metrics && !metrics.silent ? del.score : 3;
  let language = null, development = null, stats = {};
  if (metrics && !metrics.silent) {
    stats.speakingTime = Math.round(metrics.speech);
    stats.pauses = metrics.pauses; stats.longestPause = Math.round(metrics.longestPause * 10) / 10;
    stats.syllableRate = Math.round(metrics.rate * 10) / 10;
    if (metrics.speech >= seconds * 0.75) strengths.push(`You used the time well (${Math.round(metrics.speech)} s of speech in ${seconds} s).`);
    else if (metrics.speech < seconds * 0.5) improvements.push(`You spoke for only about ${Math.round(metrics.speech)} of ${seconds} seconds. Keep going: add a reason and an example until the time ends.`);
  }
  del.notes.forEach((n) => (n.startsWith('Timing was fluent') ? strengths : improvements).push(n));

  if (hasText) {
    const ws = words(transcript);
    const a = analyzeText(transcript);
    const fillers = (transcript.match(FILLERS) || []).length;
    const wpm = metrics && metrics.speech ? Math.round((ws.length / Math.max(metrics.total, 1)) * 60) : Math.round((ws.length / seconds) * 60);
    const lower = transcript.toLowerCase();
    const qWords = new Set(words(question).map(normWord).filter((w) => w.length > 4));
    const mWords = new Set(words(model || '').map(normWord).filter((w) => w.length > 5));
    const mine = new Set(ws.map(normWord));
    const onTopic = [...qWords].filter((w) => mine.has(w)).length + [...mWords].filter((w) => mine.has(w)).length * 0.5;
    const hasReason = /\b(because|since|so|the reason|that's why|as a result|which means)\b/.test(lower);
    const hasExample = /\b(for example|for instance|like when|last (year|week|term|month)|when i|once|in my (experience|case)|such as)\b/.test(lower);
    const hasStance = /\b(i (think|believe|prefer|would say|feel|guess)|in my (opinion|view)|personally|i'd say|to be honest|honestly)\b/.test(lower);
    const hasClose = /\b(so|overall|that's why|in short|all in all|so yes|so no)\b[^.]*\.?\s*$/.test(lower);
    stats = { ...stats, words: ws.length, wordsPerMinute: wpm, fillers, connectorTypes: a.metrics.connTypes, diversity: Math.round(a.metrics.diversity * 100) };

    language = 0.55 * a.grammar + 0.45 * a.vocabulary;
    if (ws.length < 45) language = Math.min(language, 3);
    development = 1.5 + (ws.length >= 95 ? 1.5 : ws.length >= 75 ? 1.25 : ws.length >= 55 ? 0.75 : ws.length >= 35 ? 0.25 : -0.5)
      + (hasStance ? 0.5 : 0) + (hasReason ? 0.6 : 0) + (hasExample ? 0.6 : 0) + (hasClose ? 0.2 : 0) + Math.min(0.6, onTopic * 0.12);
    if (onTopic < 1 && ws.length > 20) { development = Math.min(development, 2.5); improvements.push('The answer shares few words with the question. Make sure you answer exactly what was asked.'); }
    if (fillers >= 5) { delivery -= 0.5; improvements.push(`${fillers} fillers (um, uh, you know) were found. A short silent pause sounds more fluent than a filler.`); }
    if (!metrics || metrics.silent) delivery = wpm >= 110 ? 4 : wpm >= 90 ? 3.5 : wpm >= 70 ? 3 : 2.5;

    if (ws.length >= 85) strengths.push(`Well-developed answer (${ws.length} words, about ${wpm} words per minute).`);
    else improvements.push(`The answer has ${ws.length} words. A strong 45-second answer usually has 90-120 words: position, reason, example, closing sentence.`);
    if (hasReason && hasExample) strengths.push('You supported your point with both a reason and an example.');
    else { if (!hasReason) improvements.push('Give an explicit reason ("because ...", "the main reason is ...").'); if (!hasExample) improvements.push('Add a short, specific example from your own experience.'); }
    if (a.metrics.connTypes >= 3) strengths.push('Ideas are linked with a range of connecting words.'); else improvements.push('Use more linking words when you speak: "also", "however", "for instance", "so".');
    if (a.metrics.grammarErrors.length) improvements.push(`${a.metrics.grammarErrors.length} likely grammar slip(s) in the transcript: ` + a.metrics.grammarErrors.slice(0, 3).map((e) => `"${e.excerpt}" (${e.fix})`).join('; '));
    else strengths.push('No common grammar-pattern errors were found in the transcript.');
    stats.grammarNotes = a.metrics.grammarErrors.slice(0, 6);
    stats.vocabSuggestions = a.vocabSuggestions;
  }

  // Blend with self-rating where given; fall back to it where a dimension could not be measured.
  const s = self || {};
  const blend = (auto, mine, wAuto) => (auto === null ? (typeof mine === 'number' ? mine : null) : typeof mine === 'number' ? wAuto * auto + (1 - wAuto) * mine : auto);
  const d = blend(delivery, s.delivery, 0.6);
  const l = blend(language, s.language, 0.7);
  const dev = blend(development, s.development, 0.7);
  const parts = [d, l, dev].filter((x) => x !== null);
  let score = mean(parts);
  let confidence = hasText ? 'good' : typeof s.language === 'number' ? 'self-reported' : 'low';
  if (!hasText && typeof s.language !== 'number') {
    // Only timing is known: report a cautious estimate and say so.
    score = Math.min(del.score, 3.5);
    improvements.unshift('Only the timing of your speech could be measured. Type what you said (or rate yourself against the rubric) to get feedback on language and content.');
  }
  const sc = half(score);
  return {
    score: sc, confidence, level: levelFor(sc),
    subscores: { delivery: d === null ? null : half(d), language: l === null ? null : half(l), development: dev === null ? null : half(dev) },
    strengths, improvements, stats,
  };
}
