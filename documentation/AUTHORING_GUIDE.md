# TOEFL iBT 2026 Practice Test — Authoring Guide and Content Schema

This is the single source of truth for writing a practice test. Every test lives in
`content_source/test_NNN/` as five JSON files. A build tool (`tools/build_content.py`)
validates them and compiles them into `data/tests/test_NNN/` (content and answer keys are
separated there) and into an audio manifest. **Never edit `data/tests/` by hand.**

Format basis: ETS "TOEFL iBT Test: 2026 Update — Test Blueprint and Specifications Document".
All content must be ORIGINAL. Never copy or paraphrase ETS/TPO items, passages or recordings.

---------------------------------------------------------------------------------------------

## 1. Test structure (fixed for every test)

| Section   | Module  | Contents                                                                 | Items |
|-----------|---------|--------------------------------------------------------------------------|-------|
| Reading   | router  | 2 Complete-the-Words, 1 daily-life set (2 Q), 1 daily-life set (3 Q), 2 academic passages (5 Q each) | 35 |
| Reading   | lower   | 1 Complete-the-Words, 1 daily-life set (2 Q), 1 daily-life set (3 Q)       | 15 |
| Reading   | upper   | 1 Complete-the-Words, 1 academic passage (5 Q)                            | 15 |
| Listening | router  | 11 Choose-a-Response, 3 conversations (2 Q), 3 announcements (2 Q), 2 academic talks (4 Q) | 31 |
| Listening | lower   | 8 Choose-a-Response, 2 conversations (2 Q), 2 announcements (2 Q)          | 16 |
| Listening | upper   | 4 Choose-a-Response, 2 conversations (2 Q), 2 academic talks (4 Q)         | 16 |
| Writing   | —       | 10 Build-a-Sentence, 1 email, 1 academic discussion                        | 12 |
| Speaking  | —       | 7 Listen-and-Repeat sentences, 4 interview questions                       | 11 |

A candidate sits router + ONE second-stage module: 50 Reading items and 47 Listening items,
matching the official totals. Within one test, the **lower** module must be clearly easier than
the router, and the **upper** module clearly harder (denser text, more inference, less common
vocabulary, faster and more idiomatic speech).

## 2. Difficulty tiers

| Tests | Tier               | Target CEFR | Characteristics |
|-------|--------------------|-------------|-----------------|
| 1–10  | Intermediate       | B1 → B2     | Common academic vocabulary; mostly explicit information; clear organisation; some inference; conversations at a relaxed natural pace. |
| 11–25 | Upper-intermediate | B2          | Wider vocabulary, some idiom; inference and purpose questions more frequent; distractors closer to the text. |
| 26–40 | Advanced           | B2+ → C1    | Abstract ideas, complex sentences, hedging and implicit stance; questions about rhetorical function and relationships; paraphrase far from the wording of the text. |
| 41–50 | Very advanced      | C1 → C2     | Dense, nuanced texts; subtle implication; distractors that are partly true or true-but-irrelevant; idiomatic and colloquial listening; low-frequency vocabulary. |

Even in tier 1, questions must test comprehension, never string-matching. Even in tier 4,
language must stay natural — never artificially convoluted.

## 3. Universal rules for multiple-choice questions

1. Exactly four options. **The correct answer is ALWAYS written FIRST (`opts[0]`).**
   The build tool shuffles options deterministically, so you never choose a letter.
2. Exactly one defensible answer. Each distractor must be wrong for a reason you could state:
   contradicts the text, not mentioned, true but answers a different question, too extreme,
   or confuses two details.
3. Distractors are plausible and use words from the text; the correct option usually
   PARAPHRASES the text rather than repeating it.
4. Keep the four options similar in length and grammatical form. The correct option must not
   be systematically the longest or most detailed.
5. No "all of the above", "none of the above", or negative stems ("NOT/EXCEPT") — except at most
   one "NOT true" detail question per test, with NOT in capitals.
6. `why` explains in 1–3 sentences why the answer is right and, where useful, why the most
   tempting distractor is wrong. **Never mention option letters or positions** in `why`.
7. A question must not be answerable from general knowledge alone, and a listening question
   must not reveal the answer to another question.
8. `skill` is one of:
   `main_idea`, `detail`, `vocabulary`, `inference`, `purpose`, `relationship`,
   `function` (why the author/speaker says something), `attitude`, `prediction`.

MCQ object:
```json
{ "q": "Question stem?", "opts": ["correct", "distractor", "distractor", "distractor"],
  "skill": "inference", "why": "Explanation without letters." }
```

## 4. Files

### 4.1 `meta.json`
```json
{
  "number": 1,
  "tier": "intermediate",
  "title": "Short evocative title built from two of the test's topics",
  "topics": ["marine biology", "urban planning", "..."],
  "vocab": [
    { "word": "accumulate", "pos": "verb", "ipa": "/əˈkjuːmjəleɪt/",
      "def": "to gradually increase in amount over time",
      "example": "Snow accumulates on the glacier faster than it melts.",
      "syn": ["build up", "gather"], "colloc": ["accumulate evidence", "accumulate wealth"],
      "fa": "انباشته شدن", "source": "reading" }
  ]
}
```
`tier` ∈ `intermediate | upper_intermediate | advanced | very_advanced`.
`vocab`: exactly 12 useful academic/campus words or expressions that really occur in this
test's passages or transcripts (include 2–3 collocations or phrasal verbs). `fa` is an
accurate, natural Persian translation. `source` ∈ `reading | listening`.

### 4.2 `reading.json`
```json
{ "router": [ <set>, ... ], "lower": [ <set>, ... ], "upper": [ <set>, ... ] }
```
Order inside each module: Complete-the-Words first, then daily-life, then academic.

**Complete the Words** (`"type": "ctw"`)
```json
{ "type": "ctw", "topic": "geology",
  "text": "Glaciers are slow-moving rivers of ice. They form [when] snow collects [faster] than it melts ...",
  "why": ["conjunction introducing a time clause", "comparative needed before 'than'", "... 10 entries"],
  "alt": { "4": ["those"] } }
```
- One academic paragraph, 60–90 words, on the assigned topic. Encyclopaedic register.
- The first sentence is complete (no brackets). In the rest, mark **exactly 10** words with
  `[square brackets]`. The tool keeps the first half of each marked word (floor(n/2) letters)
  and blanks the rest: `[when]` → `wh__`, `[faster]` → `fas___`.
- Mark a mix of content words and function words, roughly every second or third word, as in
  a C-test. Marked words: letters only, 2–12 letters, no capitals needed, no proper nouns.
- Each blank must have ONE answer that fits the visible letters, the length, the grammar and
  the meaning. If another word truly fits, list it in `alt` (key = 1-based blank number).
  Test yourself: `th__` could be that/this/them/then/they — is yours forced by the context?
- `why`: 10 short notes (one per blank, in order) naming the clue: grammar, collocation or meaning.

**Read in Daily Life** (`"type": "daily"`)
```json
{ "type": "daily", "format": "email", "topic": "housing",
  "title": "Subject: Change to laundry room hours",
  "body": "From: Residence Services\nTo: All Baker Hall residents\n\nStarting Monday ...",
  "questions": [ <MCQ>, <MCQ> ] }
```
- `format` ∈ `email | notice | text_messages | schedule | advertisement | social_post | memo | webpage | receipt | instructions | menu | flyer`.
  Vary formats — do not use `email` for more than two of a test's four daily sets.
- 40–150 words (tier 1 may be as short as 40; lower-module sets are the shortest).
  Non-academic but realistic: campus services, housing, jobs, transport, clubs, shops, health.
- `body` is plain text with `\n` line breaks. Allowed light markup: a line starting with `# `
  is a heading, `- ` is a bullet, `**bold**`. For `text_messages`, each line is `Name: message`.
  For `schedule`/`menu`/`receipt`, use lines like `Mon | 9:00–11:00 | Room 204` (pipe-separated
  columns; first such line is the header row).
- 2 or 3 questions as required by the module table. Typical targets: purpose of the message,
  a detail needed to act, what the reader should do next, an inference about the writer.

**Read an Academic Passage** (`"type": "academic"`)
```json
{ "type": "academic", "topic": "ecology", "title": "Keystone Species",
  "text": "Paragraph one ...\n\nParagraph two ...\n\nParagraph three ...",
  "questions": [ <MCQ> x5 ] }
```
- 180–220 words, 2–4 paragraphs separated by `\n\n`, textbook-style, self-contained,
  factually accurate. Assume no specialist knowledge.
- Exactly 5 questions, using at least 4 different `skill` values. Include one `vocabulary`
  question phrased `The word "X" in the passage is closest in meaning to` (X must appear
  verbatim in the passage) and at least one `inference` question (two or more in tiers 3–4).
- Questions follow the order of information in the passage; a `main_idea` question, if any,
  comes first or last.

### 4.3 `listening.json`
```json
{ "router": [ <set>, ... ], "lower": [ <set>, ... ], "upper": [ <set>, ... ] }
```
Order inside each module: all Choose-a-Response items, then conversations, announcements, talks.

Voices — use only these ids. Give a person the same voice throughout a set; two speakers in a
conversation must have clearly different voices (normally one female, one male).
`us_f1, us_f2, us_m1, us_m2, uk_f1, uk_m1, au_f1, au_m1`
Most audio is North American; each test should also use UK and Australian voices several times.

Write for the EAR: contractions, natural fillers used sparingly ("well", "actually", "you know"),
short sentences in conversation. Spell out anything a voice could misread: write "Doctor Lee"
not "Dr. Lee", "three thirty p.m." not "3:30 PM", "twenty-five dollars" not "$25",
"Room two oh four" not "Rm 204". No abbreviations, symbols, brackets or stage directions.

**Listen and Choose a Response** (`"type": "lcr"`)
```json
{ "type": "lcr", "voice": "us_f1", "topic": "campus life",
  "text": "Do you know if the library is open this late?",
  "opts": ["I think it closes at midnight during exams.", "Yes, I borrowed it yesterday.",
           "It's on the second floor.", "No, I'm usually early."],
  "skill": "inference", "why": "..." }
```
- One spoken utterance (question, statement, offer, complaint, request), 5–18 words.
  The candidate hears it once and never sees it.
- The four options are short written replies. The correct reply is pragmatically appropriate
  and often INDIRECT (answers the intent, not the literal words). Distractors echo words or
  sounds from the utterance, answer a different question type (where/when/who), or respond to
  a misheard word. Tier 3–4 items rely on idiom, implicature, tone or politeness.
- `skill` is normally `inference` or `purpose`.

**Listen to a Conversation** (`"type": "conversation"`)
```json
{ "type": "conversation", "topic": "registration", "context": "A student is talking to an academic advisor.",
  "turns": [ { "voice": "us_m1", "text": "Hi, I was hoping to ..." }, { "voice": "us_f2", "text": "Sure, ..." } ],
  "questions": [ <MCQ>, <MCQ> ] }
```
- Two speakers, 8–12 turns, 90–150 words in total. Campus or everyday situations:
  two students, student–professor, student–staff, customer–employee.
- There must be a small problem, decision or change of plan — not just an exchange of facts.
- Exactly 2 questions (e.g. the main problem or purpose; a detail; what a speaker implies;
  what a speaker will probably do next). `context` is shown on screen; it must not give away answers.

**Listen to an Announcement** (`"type": "announcement"`)
```json
{ "type": "announcement", "topic": "library", "context": "Listen to an announcement in a university library.",
  "voice": "uk_f1", "text": "Attention, all students. ...", "questions": [ <MCQ>, <MCQ> ] }
```
- One speaker, 70–120 words: classroom, campus, residence, lab, event or transport announcements
  with specific details (times, places, conditions, exceptions, required actions).
- Exactly 2 questions (main purpose; a detail; what listeners should do; an inference).

**Listen to an Academic Talk** (`"type": "talk"`)
```json
{ "type": "talk", "topic": "psychology", "title": "The Spacing Effect",
  "context": "Listen to part of a talk in a psychology class.",
  "voice": "us_m2", "text": "So last time we ...", "questions": [ <MCQ> x4 ] }
```
- One speaker (a professor), 190–250 words on the assigned academic topic. Spoken lecture
  style: signposting, an example or analogy, a rhetorical question, a brief aside or correction.
  Must be accurate and understandable without background knowledge.
- Exactly 4 questions with at least 3 different skills: usually a `main_idea`, one or two
  `detail`, and an `inference`, `function` or `attitude` question. Do not quote long stretches
  of the talk in a stem — the candidate cannot replay audio.

For ALL listening sets: every fact needed to answer must be said in the audio. Stems and
options must not contain information that helps with another item.

### 4.4 `writing.json`
```json
{ "build": [ <item> x10 ], "email": { ... }, "discussion": { ... } }
```

**Build a Sentence** (10 items, easiest first)
```json
{ "prompt": "What did the professor say about the deadline?",
  "pre": "She", "chunks": ["said", "we could", "hand it in", "on Friday"], "post": "instead.",
  "extra": ["hands"],
  "sentence": "She said we could hand it in on Friday instead.",
  "focus": "reported speech with modal",
  "why": "After 'said', the reported clause follows subject + modal + base verb; 'on Friday' follows the object." }
```
- `prompt`: what another student says or asks. The candidate builds the reply.
- `chunks`: 4–8 word tiles **in the correct order** (the tool shuffles them). A tile is 1–3 words.
  `pre` and `post` are optional fixed text shown before/after the gaps (`post` holds the final
  punctuation at least: `"."` or `"?"`). `pre + chunks + post` joined by spaces must equal `sentence`
  exactly (no space before the punctuation).
- `extra`: optional — 0 or 1 distractor tile that is NOT used (use in about 3 of the 10 items;
  typically a wrong verb form). Only ONE order of the tiles may be grammatical and natural.
  If a second order is acceptable, list it in `"alt": [["...","..."]]`.
- Cover varied structures across the 10: embedded questions, relative clauses, passives,
  conditionals, comparatives, reported speech, gerund/infinitive patterns, adverb placement,
  negative inversion (tiers 3–4), reduced clauses (tiers 3–4).
- `focus`: short grammar label. `why`: 1–2 sentences on the rule.

**Write an Email** (7 minutes)
```json
{ "scenario": "You are a student in ... Yesterday ... happened.",
  "to": "Professor Alvarez", "subject_hint": "Missed lab session",
  "bullets": ["Explain why you missed the session", "Ask how you can make up the work", "Suggest two times you are available"],
  "keywords": [["missed","absent","ill","sick","appointment"], ["make up","catch up","reschedule","alternative"], ["available","free","Tuesday","Thursday","time"]],
  "register": "formal",
  "sample": "Subject: Missed lab session on Tuesday\n\nDear Professor Alvarez,\n\n...\n\nSincerely,\nJordan Lee",
  "why_effective": ["Opens by stating the purpose in one sentence", "..."],
  "phrases": ["I am writing to ...", "I would be grateful if ...", "..."],
  "pitfalls": ["Forgetting to propose specific times", "..."] }
```
- A realistic campus/everyday situation with exactly 3 `bullets` (things the email must do).
- `keywords`: one list per bullet (5–8 words/short phrases, lowercase) likely to appear in any
  response that covers that bullet — used for rule-based coverage feedback.
- `register` ∈ `formal | semi-formal | informal`.
- `sample`: an excellent but REALISTIC answer of 110–150 words that a strong learner could
  write in 7 minutes: clear, polite, well organised, natural vocabulary, no showing off.
- `why_effective` 3–5 points; `phrases` 5–7 reusable expressions from the sample; `pitfalls` 2–3.

**Write for an Academic Discussion** (10 minutes)
```json
{ "course": "Introduction to Sociology", "professor": "Doctor Okafor",
  "prof_post": "This week we have been discussing ... What do you think? Why?",
  "students": [ { "name": "Claire", "post": "I believe ..." }, { "name": "Tomas", "post": "I see it differently ..." } ],
  "keywords": ["remote work","commute","productivity","community"],
  "sample": "...", "why_effective": ["..."],
  "vocab": [ { "term": "a double-edged sword", "meaning": "something with both good and bad effects" } ],
  "structure_tip": "State position → reason with example → engage with a classmate → conclude",
  "pitfalls": ["Repeating Claire's point without adding anything", "..."] }
```
- `prof_post` 50–90 words ending with a clear question that allows more than one position.
  Two student posts of 40–70 words each taking different positions, each with one reason.
- `sample`: 120–160 words, takes a clear position, adds a NEW idea, refers to at least one
  classmate by name, uses a concrete example. Natural, reproducible language.
- `vocab` 6–8 topic expressions with plain meanings; `keywords` 6–10 topic words (lowercase).

### 4.5 `speaking.json`
```json
{ "repeat": { "context": "You are volunteering at the campus library. Listen to your supervisor and repeat what she says.",
              "voice": "us_f1",
              "sentences": ["Please sign in at the desk.", "... 7 sentences ..."] },
  "interview": { "topic": "Study habits", "voice": "uk_m1",
                 "intro": "Thank you for joining this research study about how students learn. I'd like to ask you a few questions.",
                 "questions": [ { "q": "...", "function": "personal experience",
                                  "model": "...", "stronger": "...", "tips": ["...", "..."] } x4 ] } }
```
**Listen and Repeat** — one campus/daily-life scenario, one voice, 7 sentences that all belong
to that scenario and rise steadily in length and complexity:
sentences 1–2: 4–7 words, one clause; 3–4: 8–11 words; 5–6: 12–15 words with a dependent or
relative clause; 7: 15–20 words, complex. (Tier 1 stays near the lower bounds, tier 4 the upper.)
Use contractions and natural spoken phrasing. No numbers written as digits.

**Take an Interview** — one topic, 4 questions that get harder:
Q1 personal fact/habit → Q2 experience or preference with reason → Q3 opinion on a wider issue →
Q4 abstract/evaluative or speculative (prediction, trade-off, "some people say...").
- `q` is spoken by the interviewer (15–35 words, natural speech). No preparation time; 45-second answers.
- `model`: a good, natural 45-second answer (85–110 words) — B2 level, clear structure.
- `stronger`: a more developed C1 answer (100–125 words) showing better vocabulary, a specific
  example and smoother linking — still natural spoken English, first person.
- `function` ∈ `personal experience | preference | opinion | explanation | prediction | evaluation`.
- `tips`: 2–3 short, specific tips for that question.

## 5. Quality checklist before you finish
- Counts match section 1 exactly; every MCQ has 4 options and the correct one is first.
- Every reading answer is provable from the text; every listening answer from the audio text.
- No topic, passage, scenario, name-swap or sentence is reused from another test.
- Word counts are inside the stated ranges.
- JSON is valid UTF-8; straight double quotes only; no trailing commas; no comments.
- Use a variety of names and cultural backgrounds; avoid sensitive or distressing topics
  (ETS fairness guidelines): no violence, religion disputes, partisan politics, illness tragedies.
