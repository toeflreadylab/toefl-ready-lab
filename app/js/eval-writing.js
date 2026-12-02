// Offline, rule-based evaluation of written (and transcribed spoken) responses.
//
// This is NOT an AI rater and not an ETS score. It measures things a program can measure
// reliably - task coverage, length, organisation signals, sentence variety, vocabulary range,
// and a list of common learner-error patterns - and turns them into a 0-5 rubric estimate with
// the evidence shown. Subtle errors and the quality of ideas are beyond it, which is why every
// result is labelled an estimate and placed next to a model answer for self-comparison.

import { words, clamp, mean } from './util.js';

export const CONNECTORS = {
  addition: ['in addition', 'moreover', 'furthermore', 'also', 'besides', 'what is more', 'as well as', 'not only'],
  contrast: ['however', 'although', 'though', 'whereas', 'while', 'on the other hand', 'nevertheless', 'yet', 'despite', 'in contrast', 'even though', 'that said', 'still'],
  cause: ['because', 'since', 'therefore', 'as a result', 'so that', 'consequently', 'thus', 'due to', 'for this reason', 'this means', 'which means'],
  example: ['for example', 'for instance', 'such as', 'in particular', 'to illustrate', 'in my experience', 'when i was'],
  sequence: ['first', 'firstly', 'second', 'secondly', 'finally', 'then', 'after that', 'to begin with', 'in the end'],
  conclusion: ['in conclusion', 'overall', 'to sum up', 'in short', 'on balance', 'all in all', 'for these reasons'],
  condition: ['if', 'unless', 'as long as', 'provided that', 'otherwise', 'would'],
};

const ACADEMIC = new Set(('analyze approach area assess assume authority available benefit concept consist constitute context contract create data define derive distribute economy environment establish estimate evident factor finance formula function identify income indicate individual interpret involve issue labor legal major method occur percent period policy principle proceed process require research respond role section significant similar source specific structure theory vary achieve acquire affect appropriate aspect assist category chapter commission community complex compute conclude conduct consequence construct consume credit culture design distinct element equate evaluate feature final focus impact injure institute invest maintain normal obtain participate perceive positive potential previous primary purchase range region regulate relevant reside resource restrict secure seek select site strategy survey text tradition transfer alternative circumstance comment compensate component consent considerable constant constrain contribute convene coordinate core corporate correspond criteria deduce demonstrate document dominate emphasis ensure exclude framework fund illustrate immigrate imply initial instance interact justify layer link locate maximize minor negate outcome partner philosophy physical proportion publish react register rely remove scheme sequence shift specify sufficient task technical technique technology valid volume access adequate annual apparent approximate attitude attribute civil code commit communicate concentrate conference contrast cycle debate despite dimension domestic emerge error ethnic goal grant hence hypothesis implement implicate impose integrate internal investigate job label mechanism obvious occupy option output overall parallel parameter phase predict principal prior professional project promote regime resolve retain series statistic status stress subsequent sum summary undertake academic adjust alter amend aware capacity challenge clause compound conflict consult contact decline discrete draft enable energy enforce entity equivalent evolve expand expose external facilitate fundamental generate generation image liberal licence logic margin medical mental modify monitor network notion objective orient perspective precise prime psychology pursue ratio reject revenue stable style substitute sustain symbol target transit trend version welfare whereas flexible crucial essential effective efficient beneficial valuable practical realistic sustainable meaningful worthwhile demanding rewarding').split(' '));

const UPGRADES = [
  [/\bvery important\b/i, 'crucial, essential, vital'], [/\bvery good\b/i, 'excellent, highly effective'], [/\bvery bad\b/i, 'harmful, damaging'],
  [/\ba lot of\b/i, 'many, a great deal of, numerous'], [/\blots of\b/i, 'many, plenty of, numerous'], [/\bgood\b/i, 'beneficial, valuable, effective (choose by meaning)'],
  [/\bbad\b/i, 'harmful, negative, unhelpful'], [/\bbig\b/i, 'significant, major, considerable'], [/\bthings?\b/i, 'aspect, factor, issue, point'],
  [/\bget\b/i, 'obtain, receive, gain, become'], [/\bshow(s|ed)?\b/i, 'demonstrate, indicate, reveal'], [/\bhelp(s|ed)?\b/i, 'support, assist, enable'],
  [/\bproblems?\b/i, 'issue, challenge, difficulty'], [/\bi think\b/i, 'I believe, in my view, it seems to me (vary these)'], [/\bnowadays\b/i, 'today, in recent years'],
  [/\bkids?\b/i, 'children, young people'], [/\bstuff\b/i, 'material, items, content'], [/\bnice\b/i, 'pleasant, enjoyable, welcoming'],
];

// Common learner-error patterns: [regex, what is wrong, how to fix]. Conservative on purpose.
const RULES = [
  [/(^|[.!?]\s+|\n)(i)\s/g, "The pronoun 'I' is always a capital letter.", "Write 'I'."],
  [/\b(he|she|it)\s+(go|have|do|make|need|want|like|say|think|know|take|come|give|work|live|study|help|get|use|seem|become)\b(?!\s*n't)/gi, 'Subject-verb agreement: third-person singular needs -s.', "Use 'goes / has / does / makes ...'"],
  [/\b(they|we|you|people|students)\s+(was|is|has|does)\b/gi, 'Subject-verb agreement: plural subject with singular verb.', "Use 'were / are / have / do'."],
  [/\bI\s+(has|is|are|were)\b/g, "Verb form does not agree with 'I'.", "Use 'I have / I am / I was'."],
  [/\bthere\s+is\s+(many|several|some|a lot of|lots of|two|three|few)\s+\w+s\b/gi, "'There is' with a plural noun.", "Use 'There are'."],
  [/\b(informations|advices|equipments|furnitures|homeworks|knowledges|researches|feedbacks|evidences|softwares|luggages|traffics)\b/gi, 'This noun is uncountable in English and has no plural form.', "Remove the -s (and use 'some' or 'a piece of')."],
  [/\b(did|didn't|does|doesn't|do|don't|can|can't|could|couldn't|will|won't|would|wouldn't|should|shouldn't|must|might|may)\s+(went|came|saw|took|made|gave|got|had|did|said|told|knew|thought|found|wrote|bought|ate|ran|spoke|was|were|goes|has|makes)\b/gi, 'After an auxiliary or modal verb, use the base form of the verb.', "e.g. 'did not go', 'could see', 'will have'."],
  [/\bmore\s+(better|worse|easier|harder|bigger|smaller|faster|cheaper|older|younger|higher|lower)\b/gi, 'Double comparative.', "Use only the comparative: 'better', 'easier' ..."],
  [/\bmost\s+(best|worst|easiest|biggest)\b/gi, 'Double superlative.', "Use only 'the best', 'the easiest' ..."],
  [/\bdiscuss(ed|es|ing)?\s+about\b/gi, "'Discuss' takes a direct object.", "Write 'discuss the problem' (no 'about')."],
  [/\bdespite\s+of\b/gi, "'Despite' is not followed by 'of'.", "Use 'despite' or 'in spite of'."],
  [/\baccording\s+to\s+(me|my opinion)\b/gi, "'According to' is used for other people's views.", "Use 'In my opinion' or 'In my view'."],
  [/\bin\s+my\s+opinion,?\s+I\s+(think|believe)\b/gi, 'Redundant: two opinion markers together.', "Use either 'In my opinion, ...' or 'I think ...'."],
  [/\blook(ing)?\s+forward\s+to\s+(hear|see|meet|receive|work|get|talk|speak|learn)\b/gi, "'Look forward to' is followed by the -ing form.", "e.g. 'I look forward to hearing from you.'"],
  [/\bsuggest(ed|s)?\s+(me|you|him|her|us|them)\s+to\b/gi, "'Suggest' is not followed by object + infinitive.", "Use 'suggest that we ...' or 'suggest doing ...'."],
  [/\bexplain(ed|s)?\s+(me|you|him|her|us|them)\b/gi, "'Explain' needs 'to' before the person.", "Write 'explain to me' or 'explain it to me'."],
  [/\b(depend|depends|depended|depending)\s+(of|from)\b/gi, "Wrong preposition after 'depend'.", "Use 'depend on'."],
  [/\binterested\s+(on|for|about)\b/gi, "Wrong preposition after 'interested'.", "Use 'interested in'."],
  [/\b(arrive|arrived|arrives)\s+to\b/gi, "Wrong preposition after 'arrive'.", "Use 'arrive at' (a place) or 'arrive in' (a city/country)."],
  [/\bmarried\s+with\b/gi, "Wrong preposition after 'married'.", "Use 'married to'."],
  [/\bgood\s+in\s+(math|english|sports|science|writing|speaking)\b/gi, "Wrong preposition after 'good'.", "Use 'good at'."],
  [/\b(can|could|will|would|should|must)\s+able\s+to\b/gi, "Modal + 'able to' needs 'be'.", "Write 'can' alone or 'will be able to'."],
  [/\b(enjoy|enjoys|enjoyed|avoid|avoids|avoided|finish|finished|consider|considered|suggest|suggested|mind)\s+to\s+\w+/gi, 'This verb is followed by the -ing form, not the infinitive.', "e.g. 'enjoy studying', 'avoid making'."],
  [/\b(want|wants|wanted|decide|decided|hope|hoped|plan|planned|need|needed|agree|agreed)\s+(\w+ing)\b/gi, 'This verb is normally followed by the infinitive.', "e.g. 'want to study', 'decided to go'."],
  [/\b(a)\s+([aeiou]\w+)/gi, "Use 'an' before a vowel sound.", "Write 'an' (check: 'a university', 'a European' are correct exceptions)."],
  [/\ban\s+([bcdfgjklmnpqrstvwxyz]\w+)/gi, "Use 'a' before a consonant sound.", "Write 'a' (check: 'an hour', 'an honest' are correct exceptions)."],
  [/\bsince\s+(\d+|two|three|four|five|six|many|several|a few)\s+(years|months|weeks|days|hours)\b/gi, "'Since' is used with a starting point, 'for' with a length of time.", "Write 'for three years'."],
  [/\b(every|each)\s+(students|people|classes|teachers|days|weeks)\b/gi, "'Every/each' is followed by a singular noun.", "Write 'every student', 'each class'."],
  [/\b(one of the)\s+(\w+[^s\s.,])\s+(is|was|that|who|which)\b/gi, "'One of the' is followed by a plural noun.", "Write 'one of the reasons', 'one of the students'."],
  [/\b(alot)\b/gi, 'Spelling.', "Write 'a lot' as two words."],
  [/\bcould\s+of\b|\bshould\s+of\b|\bwould\s+of\b/gi, "Spelling of 'have' after a modal.", "Write 'could have', 'should have', 'would have'."],
  [/\bits\s+(a|an|the|very|not|really|important|difficult|easy|true|clear|possible)\b/gi, "'Its' (possessive) is probably meant to be 'it's' (it is).", "Write 'it's' or 'it is'."],
  [/\b(the)\s+\1\b|\b(a)\s+\2\b|\b(to)\s+\3\b|\b(and)\s+\4\b|\b(is)\s+\5\b|\b(of)\s+\6\b|\b(in)\s+\7\b/gi, 'Repeated word.', 'Delete one of them.'],
  [/\s+[,.;:!?]/g, 'There should be no space before punctuation.', 'Remove the space.'],
  [/[,;:][A-Za-z]/g, 'A space is needed after punctuation.', 'Add a space.'],
  [/(?<!\b(?:[ap]\.m|e\.g|i\.e|etc|vs|approx|no))[.!?]\s+[a-z]/g, 'A sentence should start with a capital letter.', 'Capitalise the first word.'],
  [/\b(dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|im|ive|thats|theres)\b/gi, 'Missing apostrophe in a contraction.', "e.g. don't, can't, I'm, that's."],
  [/\b(childs|mans|womans|peoples|childrens)\b/gi, 'Irregular plural.', "Use 'children', 'men', 'women', 'people'."],
  [/\b(much)\s+(people|students|friends|books|problems|reasons|things|ideas|countries)\b/gi, "'Much' is used with uncountable nouns.", "Use 'many'."],
  [/\b(less)\s+(people|students|cars|problems|mistakes|opportunities)\b/gi, "'Less' is used with uncountable nouns.", "Use 'fewer'."],
  [/\b(make|made|makes)\s+(a |my |the )?(homework|research|exercise|a party)\b/gi, "Collocation: this noun goes with 'do' (or 'have' for a party).", "Write 'do homework', 'do research'."],
  [/\b(say|said|says)\s+(me|him|her|us|them)\b/gi, "'Say' is not followed directly by a person.", "Use 'tell me' or 'say to me'."],
  [/\bI\s+am\s+agree\b|\bI'm\s+agree\b/gi, "'Agree' is a verb, not an adjective.", "Write 'I agree'."],
  [/\bin\s+the\s+other\s+hand\b/gi, 'Fixed expression.', "Write 'on the other hand'."],
];
const A_EXCEPT = /^(uni|use|usu|uti|euro|one|once|ubiq|unanim|user|usa)/i;
const AN_EXCEPT = /^(hour|honest|honor|honour|heir|mba|x-ray|fbi|html|sms|mp3)/i;
const INFORMAL = /\b(gonna|wanna|gotta|kinda|sorta|ain't|thx|pls|plz|btw|lol|u r|ur|hey|yeah|nope|yep|cuz|coz|stuff|guys|awesome|super)\b/gi;

export function sentences(text) {
  return (text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"'(])/).map((s) => s.trim()).filter((s) => words(s).length > 0);
}

function findConnectors(lower) {
  const found = {};
  for (const [cat, list] of Object.entries(CONNECTORS)) {
    const hits = list.filter((c) => new RegExp('\\b' + c.replace(/ /g, '\\s+') + '\\b').test(lower));
    if (hits.length) found[cat] = hits;
  }
  return found;
}

function lexicalDiversity(ws) {
  // Moving-average type-token ratio over 40-word windows: stable across lengths.
  const w = ws.map((x) => x.toLowerCase());
  if (w.length < 10) return w.length ? new Set(w).size / w.length : 0;
  const win = Math.min(40, w.length);
  let sum = 0, n = 0;
  for (let i = 0; i + win <= w.length; i++) { sum += new Set(w.slice(i, i + win)).size / win; n++; }
  return sum / n;
}

export function findErrors(text, wordlist) {
  const out = [];
  const seen = new Set();
  for (const [rx, issue, fix] of RULES) {
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(text)) !== null) {
      const excerpt = m[0].trim();
      if (m.index === rx.lastIndex) rx.lastIndex++;
      if (!excerpt) continue;
      if (issue.startsWith("Use 'an'") && A_EXCEPT.test(m[2] || '')) continue;
      if (issue.startsWith("Use 'a' ") && AN_EXCEPT.test(m[1] || '')) continue;
      if (issue.startsWith("The pronoun 'I'") && !/\bi\s$/.test(m[0])) continue;
      const key = issue + '|' + m.index;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ index: m.index, length: m[0].length, excerpt, issue, fix, kind: 'grammar' });
      if (out.length > 60) break;
    }
  }
  if (wordlist && wordlist.size) {
    const rx = /\b[a-z][a-z']{3,}\b/g;
    let m, n = 0;
    while ((m = rx.exec(text)) !== null && n < 15) {
      const w = m[0].toLowerCase().replace(/'s$/, '');
      if (wordlist.has(w) || wordlist.has(w.replace(/(s|es|ed|ing|ly|er|est)$/, '')) || wordlist.has(w.replace(/(ies|ied)$/, 'y')) ||
        wordlist.has(w.replace(/(ing|ed)$/, 'e')) || wordlist.has(w.replace(/(.)\1(ing|ed)$/, '$1'))) continue;
      out.push({ index: m.index, length: m[0].length, excerpt: m[0], issue: 'Possible spelling mistake (word not in the app\'s word list).', fix: 'Check the spelling.', kind: 'spelling' });
      n++;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

function baseMetrics(text, wordlist) {
  const ws = words(text);
  const sents = sentences(text);
  const lower = ' ' + text.toLowerCase().replace(/\s+/g, ' ') + ' ';
  const lens = sents.map((s) => words(s).length);
  const errors = findErrors(text, wordlist);
  const grammarErrors = errors.filter((e) => e.kind === 'grammar');
  const connectors = findConnectors(lower);
  const connTypes = Object.keys(connectors).length;
  const academic = [...new Set(ws.map((w) => w.toLowerCase()).filter((w) => ACADEMIC.has(w) || ACADEMIC.has(w.replace(/(s|d|ed|ing|ly)$/, ''))))];
  const starts = sents.map((s) => (words(s)[0] || '').toLowerCase());
  const startCounts = {};
  starts.forEach((s) => { startCounts[s] = (startCounts[s] || 0) + 1; });
  const repeatedStart = Object.entries(startCounts).filter(([, c]) => c >= 3 && c / Math.max(1, sents.length) >= 0.4).map(([w]) => w);
  const complex = sents.filter((s) => /\b(because|although|though|while|whereas|which|who|that|if|unless|since|when|after|before|so that|even though)\b/i.test(s)).length;
  return {
    words: ws.length, sentences: sents.length, avgSentence: mean(lens), longest: Math.max(0, ...lens), shortSentences: lens.filter((l) => l <= 7).length,
    diversity: lexicalDiversity(ws), academic, connectors, connTypes, errors, grammarErrors,
    errorsPer100: ws.length ? (100 * grammarErrors.length) / ws.length : 0, paragraphs: text.split(/\n\s*\n/).filter((p) => p.trim()).length,
    repeatedStart, complexShare: sents.length ? complex / sents.length : 0, sents, lens,
  };
}

function languageScores(m) {
  // Grammar accuracy: errors per 100 words (detected patterns only).
  let grammar = m.errorsPer100 <= 0.4 ? 5 : m.errorsPer100 <= 1.2 ? 4.5 : m.errorsPer100 <= 2.2 ? 4 : m.errorsPer100 <= 3.5 ? 3.5 : m.errorsPer100 <= 5 ? 3 : m.errorsPer100 <= 7 ? 2.5 : 2;
  // Range: sentence complexity lifts or limits the grammar score.
  if (m.complexShare < 0.2 && m.sentences >= 4) grammar = Math.min(grammar, 3.5);
  if (m.complexShare >= 0.45 && m.avgSentence >= 14) grammar = Math.min(5, grammar + 0.25);
  let vocab = m.diversity >= 0.8 ? 4.5 : m.diversity >= 0.74 ? 4 : m.diversity >= 0.68 ? 3.5 : m.diversity >= 0.6 ? 3 : 2.5;
  const acadRate = m.words ? (100 * m.academic.length) / m.words : 0;
  if (acadRate >= 5) vocab += 0.5; else if (acadRate >= 2.5) vocab += 0.25; else if (acadRate < 1 && m.words > 60) vocab -= 0.25;
  if (m.words < 50) { grammar = Math.min(grammar, 3); vocab = Math.min(vocab, 3); }
  return { grammar: clamp(grammar, 0, 5), vocabulary: clamp(vocab, 0, 5) };
}

function structureNotes(m) {
  const notes = [];
  if (m.sentences >= 4 && m.shortSentences / m.sentences > 0.5) {
    const pair = m.sents.filter((s) => words(s).length <= 7).slice(0, 2);
    notes.push({ issue: 'Many sentences are very short, which makes the writing sound basic.', fix: 'Join related ideas with because, although, which or so that.', example: pair.length === 2 ? `For example, combine: "${pair[0]}" + "${pair[1]}"` : '' });
  }
  if (m.longest > 42) notes.push({ issue: `One sentence has ${m.longest} words and is hard to follow.`, fix: 'Split it into two sentences at a natural break (before "and", "but" or "which").', example: '' });
  if (m.repeatedStart.length) notes.push({ issue: `Several sentences begin with "${m.repeatedStart[0]}".`, fix: 'Vary sentence openings: start with a linking phrase, a time expression or a dependent clause.', example: '' });
  if (m.complexShare < 0.25 && m.sentences >= 4) notes.push({ issue: 'Few sentences contain a dependent clause.', fix: 'Add reasons and conditions inside the sentence (because, if, although, which) to show grammatical range.', example: '' });
  if (m.avgSentence > 0 && Math.max(...m.lens) - Math.min(...m.lens) < 6 && m.sentences >= 5) notes.push({ issue: 'All sentences are about the same length.', fix: 'Mix one or two short, direct sentences with longer explanatory ones for a more natural rhythm.', example: '' });
  return notes;
}

function vocabSuggestions(text) {
  const out = [];
  for (const [rx, alt] of UPGRADES) { const m = text.match(rx); if (m) out.push({ used: m[0], alternatives: alt }); }
  return out.slice(0, 8);
}

export function levelFor(score) {
  return score >= 4.75 ? 'C1+ / C2' : score >= 4 ? 'C1' : score >= 3.25 ? 'B2' : score >= 2.5 ? 'B1' : score >= 1.5 ? 'A2' : 'A1';
}
const half = (x) => Math.round(clamp(x, 0, 5) * 2) / 2;

/** Email task. task = public prompt, key = answers['W.email']. */
export function evaluateEmail(text, task, key, wordlist) {
  text = (text || '').trim();
  const m = baseMetrics(text, wordlist);
  if (m.words < 5) return emptyResult('No response was written.');
  const lower = text.toLowerCase();
  const coverage = (key.keywords || []).map((list, i) => {
    const hits = list.filter((k) => lower.includes(k.toLowerCase()));
    return { bullet: task.bullets[i], covered: hits.length >= 1, strong: hits.length >= 2, hits };
  });
  const covered = coverage.filter((c) => c.covered).length;
  const greeting = /^\s*(subject:.*\n+)?\s*(dear|hello|hi|good (morning|afternoon|evening)|to whom)/i.test(text);
  const closing = /(sincerely|regards|best wishes|thank you|thanks|yours|kind regards|best|respectfully)[,!.]?\s*\n?.{0,40}$/is.test(text);
  const informal = [...new Set((text.match(INFORMAL) || []).map((x) => x.toLowerCase()))];
  const formal = key.register === 'formal';
  const contractions = (text.match(/\b\w+'(t|re|ve|ll|d|m)\b/g) || []).length;
  const polite = /\b(could you|would you|would it be possible|i would (like|appreciate|be grateful)|i was wondering|please|may i)\b/i.test(text);

  let task5 = [1.5, 2.5, 3.75, 5][covered];
  if (coverage.filter((c) => c.strong).length < covered) task5 -= 0.25;
  if (m.words < 60) task5 -= 1; else if (m.words < 85) task5 -= 0.5;
  let org = 2.5 + (greeting ? 0.75 : 0) + (closing ? 0.75 : 0) + (m.paragraphs >= 3 ? 0.5 : m.paragraphs === 2 ? 0.25 : 0) + (m.connTypes >= 2 ? 0.5 : m.connTypes === 1 ? 0.25 : 0);
  let tone = 4 + (polite ? 0.5 : -0.5) - informal.length * 0.5 - (formal && contractions > 2 ? 0.5 : 0) + (greeting && closing ? 0.5 : 0);
  const lang = languageScores(m);
  const sub = { task: clamp(task5, 0, 5), organization: clamp(org, 0, 5), tone: clamp(tone, 0, 5), grammar: lang.grammar, vocabulary: lang.vocabulary };
  let score = 0.36 * sub.task + 0.16 * sub.organization + 0.12 * sub.tone + 0.2 * sub.grammar + 0.16 * sub.vocabulary;
  if (covered === 0) score = Math.min(score, 1.5);
  else if (covered === 1) score = Math.min(score, 2.5);
  if (m.words < 25) score = Math.min(score, 1.5);
  else if (m.words < 50) score = Math.min(score, 2.5);
  else if (m.words < 75) score = Math.min(score, 3.5);

  const strengths = [], improve = [];
  if (covered === 3) strengths.push('All three required points are addressed.'); else coverage.filter((c) => !c.covered).forEach((c) => improve.push(`The point "${c.bullet}" does not seem to be covered. Every bullet in the task must be answered.`));
  if (greeting && closing) strengths.push('The email has an appropriate greeting and closing.'); else { if (!greeting) improve.push('Start with a greeting such as "Dear Professor ...," on its own line.'); if (!closing) improve.push('End with a closing line ("Thank you for your help.") and a sign-off such as "Sincerely," followed by your name.'); }
  if (polite) strengths.push('Requests are phrased politely.'); else improve.push('Use polite request forms: "Could you ...?", "I would be grateful if ...", "Would it be possible to ...?"');
  if (informal.length) improve.push(`Informal words (${informal.join(', ')}) do not suit this ${key.register} email.`);
  if (formal && contractions > 2) improve.push('In a formal email, write full forms (I am, I would) instead of contractions.');
  if (m.words < 85) improve.push(`The email has ${m.words} words. Aim for about 100-140 words so each point is developed with one supporting detail.`); else if (m.words > 190) improve.push('The email is longer than necessary; in 7 minutes, a focused 110-140 words is safer than a long, unchecked one.'); else strengths.push(`Appropriate length (${m.words} words).`);
  if (m.paragraphs < 2) improve.push('Use short paragraphs: one for the reason for writing, one for the request, one for the practical details.');
  return finish(score, sub, m, strengths, improve, text, { coverage, greeting, closing, register: key.register, informal });
}

/** Academic discussion task. task = public prompt, key = answers['W.discussion']. */
export function evaluateDiscussion(text, task, key, wordlist) {
  text = (text || '').trim();
  const m = baseMetrics(text, wordlist);
  if (m.words < 5) return emptyResult('No response was written.');
  const lower = text.toLowerCase();
  const position = /\b(i (think|believe|agree|disagree|feel|would argue|support|am convinced)|in my (view|opinion)|from my (perspective|point of view)|personally|i'm (in favor|against)|it seems to me)\b/i.test(text);
  const names = task.students.map((s) => s.name).filter((n) => new RegExp('\\b' + n + "('s)?\\b", 'i').test(text));
  const example = /\b(for example|for instance|such as|when i|in my (country|city|experience|school|hometown)|last (year|term|month)|my (friend|brother|sister|school|university|cousin))\b/i.test(text);
  const kw = (key.keywords || []).filter((k) => lower.includes(k.toLowerCase()));
  // Copying check: share of 5-word sequences that also appear in the prompt posts.
  const src = (task.prof_post + ' ' + task.students.map((s) => s.post).join(' ')).toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/);
  const grams = new Set();
  for (let i = 0; i + 5 <= src.length; i++) grams.add(src.slice(i, i + 5).join(' '));
  const mine = lower.replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean);
  let copied = 0, totalG = 0;
  for (let i = 0; i + 5 <= mine.length; i++) { totalG++; if (grams.has(mine.slice(i, i + 5).join(' '))) copied++; }
  const copyShare = totalG ? copied / totalG : 0;
  const conclusion = /(in conclusion|overall|for these reasons|to sum up|on balance|that is why|therefore, i)/i.test(text);

  let task5 = 2 + (position ? 1 : 0) + (example ? 0.75 : 0) + (kw.length >= 3 ? 0.75 : kw.length >= 1 ? 0.4 : 0) + (names.length ? 0.5 : 0);
  if (m.words < 70) task5 -= 1.25; else if (m.words < 100) task5 -= 0.5;
  if (copyShare > 0.25) task5 -= 1.5; else if (copyShare > 0.12) task5 -= 0.5;
  let org = 2.25 + Math.min(1.5, m.connTypes * 0.4) + (conclusion ? 0.5 : 0) + (position && /^.{0,220}\b(i |in my|personally)/is.test(text) ? 0.5 : 0) + (m.sentences >= 5 ? 0.25 : 0);
  const lang = languageScores(m);
  const sub = { task: clamp(task5, 0, 5), organization: clamp(org, 0, 5), grammar: lang.grammar, vocabulary: lang.vocabulary };
  let score = 0.38 * sub.task + 0.2 * sub.organization + 0.22 * sub.grammar + 0.2 * sub.vocabulary;
  if (m.words < 30) score = Math.min(score, 1.5);
  else if (m.words < 60) score = Math.min(score, 2.5);
  else if (m.words < 90) score = Math.min(score, 3.5);
  if (copyShare > 0.4) score = Math.min(score, 2);

  const strengths = [], improve = [];
  if (position) strengths.push('A clear personal position is stated.'); else improve.push('State your own position clearly in the first or second sentence ("In my view, ...").');
  if (example) strengths.push('The argument is supported with an example or personal experience.'); else improve.push('Add one specific example (a situation, a place, an experience). Raters reward concrete support far more than general statements.');
  if (names.length) strengths.push(`You engage with a classmate's idea (${names.join(', ')}).`); else improve.push(`Refer to one of the other posts by name (${task.students.map((s) => s.name).join(' or ')}) and say why you agree or disagree; this shows you are contributing to the discussion.`);
  if (copyShare > 0.12) improve.push('Parts of the response repeat the wording of the posts. Use your own words and add a new idea.');
  if (m.words < 100) improve.push(`The response has ${m.words} words. ETS suggests at least 100; aim for 120-150.`); else strengths.push(`Sufficient length (${m.words} words).`);
  if (m.connTypes < 3) improve.push('Use a wider range of linking expressions: contrast (however, although), reason (because, as a result), example (for instance) and conclusion (overall).'); else strengths.push('Ideas are connected with a variety of linking expressions.');
  if (!conclusion && m.words >= 80) improve.push('Finish with one short concluding sentence that returns to your position.');
  return finish(score, sub, m, strengths, improve, text, { position, example, names, keywords: kw, copyShare });
}

function finish(score, sub, m, strengths, improve, text, extra) {
  if (m.grammarErrors.length === 0) strengths.push('No common grammar-pattern errors were detected (subtle errors may remain: compare with the sample).');
  else improve.push(`${m.grammarErrors.length} likely grammar or mechanics problem(s) were detected; see the corrections list.`);
  if (m.academic.length >= 4) strengths.push(`Good use of academic vocabulary (${m.academic.slice(0, 5).join(', ')}).`);
  if (m.diversity < 0.66 && m.words > 60) improve.push('Vocabulary is repeated often. Replace repeated words with synonyms or pronouns.');
  const s = half(score);
  return {
    score: s, level: levelFor(s), subscores: Object.fromEntries(Object.entries(sub).map(([k, v]) => [k, half(v)])),
    strengths, improvements: improve, corrections: m.errors.slice(0, 25), structure: structureNotes(m), vocabSuggestions: vocabSuggestions(text),
    stats: { words: m.words, sentences: m.sentences, avgSentence: Math.round(m.avgSentence * 10) / 10, diversity: Math.round(m.diversity * 100), connectors: m.connectors, academic: m.academic, paragraphs: m.paragraphs, errorsPer100: Math.round(m.errorsPer100 * 10) / 10 },
    ...extra,
  };
}
function emptyResult(msg) {
  return { score: 0, level: '–', subscores: {}, strengths: [], improvements: [msg], corrections: [], structure: [], vocabSuggestions: [], stats: { words: 0, sentences: 0, avgSentence: 0, diversity: 0, connectors: {}, academic: [], paragraphs: 0, errorsPer100: 0 }, empty: true };
}

/** Used by the speaking evaluator for transcripts. */
export function analyzeText(text, wordlist) {
  const m = baseMetrics(text || '', null);
  const lang = languageScores(m);
  return { metrics: m, grammar: lang.grammar, vocabulary: lang.vocabulary, vocabSuggestions: vocabSuggestions(text || ''), structure: structureNotes(m) };
}
