# Writer brief — one complete practice test

You are writing ONE complete, original TOEFL iBT (2026 format) practice test as structured JSON
files. The quality bar is serious commercial test-prep material comparable to official practice
tests: natural English, accurate academic content, questions that test comprehension, plausible
distractors, and exactly one defensible answer per question.

Project root: `<project folder>`
Your test number NNN and tier are given in your task message.

## Read first, completely
1. `documentation\AUTHORING_GUIDE.md` — the schema and rules. Binding; follow it exactly.
2. `content_source\test_001\` (all five JSON files) — the hand-written reference test for format
   and craftsmanship. It is tier "intermediate".
3. A finished test of YOUR tier, to calibrate difficulty (read reading.json and listening.json):
   intermediate → test_002, upper_intermediate → test_011, advanced → test_026,
   very_advanced → test_041 (if test_041 is not finished yet, use test_026 and go clearly beyond it).
4. `content_source\test_NNN\brief.json` — your assigned topics and seeds. Academic topics are
   fixed (you choose the angle); seeds are starting points whose concrete details you invent.

## Difficulty
Follow section 2 of the guide for your tier. Inside your test: lower module < router < upper
module. The lower module of even a very advanced test is still about B2.
- upper_intermediate: wider vocabulary and some idiom; more inference/purpose/function questions;
  distractors closer to the text; fully natural listening pace with some indirect meaning.
- advanced: abstract ideas, complex sentences, hedging and implicit stance; rhetorical-function,
  relationship and inference questions; correct options paraphrase far from the text's wording;
  listening with idiom and implicature.
- very_advanced: dense, nuanced texts; subtle implication and authorial stance; low-frequency
  academic vocabulary; distractors that are partly true or true-but-irrelevant; idiomatic,
  colloquial listening where meaning is often indirect; Build-a-Sentence with inversion, reduced
  clauses and complex noun phrases.
Language must always stay natural and accurate — never artificially convoluted.

## Write
Five files in `content_source\test_NNN\`: reading.json, listening.json, writing.json,
speaking.json, meta.json. **Save each file as soon as it is complete** (do not hold everything
until the end), so that work survives an interruption.

## Validate
From the project root in PowerShell:

    $env:PYTHONIOENCODING='utf-8'; python tools\build_content.py --check NNN

Fix every ERROR and every warning (the "correct option is the single longest" warning must
disappear: shorten correct options or lengthen distractors so the answer cannot be recognised by
length). If a DUPLICATE sentence involving your test is reported, rewrite yours. Re-run until the
line for your test shows `errors=0 warnings=0`.

## What reviewers will check independently
- The correct option is always FIRST in "opts". After writing each question, re-read the passage
  or transcript and try to defend each distractor; if one can be defended, rewrite the item.
  Never write an item that can be answered without the text.
- Complete-the-Words: for every blank, the visible first half plus the exact length must force
  one word in context; list genuine alternatives in "alt".
- Listening text is written for the ear, with no digits, symbols or abbreviations. Every answer
  is stated or clearly implied in the spoken text. Use the voice ids from the guide, including UK
  and AU voices several times. Two speakers in a conversation need clearly different voices.
- Academic content is factually accurate. Do not invent studies, statistics, quotations or
  people. Mention real people or dates only if you are sure they are correct.
- Nothing is reused from other tests: no passage, scenario, sentence or question idea. Standard
  question stems and standard listening context lines ("Listen to part of a talk in a biology
  class.") may of course follow the usual wording.
- Sample answers (email, discussion, interview) are excellent but natural and reproducible by a
  strong learner, inside the word ranges.
- Persian ("fa") vocabulary translations are accurate and natural.
- Names and settings are varied and culturally diverse; no sensitive or distressing topics.

## Constraints
Create or edit files ONLY inside `content_source\test_NNN\` (do not delete brief.json). Do not
run the build tool without `--check`. Do not edit the guide, the tools or other tests.

## Final reply (under 100 words)
The validator's final line for your test, and any rule you could not fully satisfy with the
reason. Nothing else.
