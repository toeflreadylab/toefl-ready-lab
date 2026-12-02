# Scoring method (practice estimates)

**None of the scores in this application are official ETS scores.** They are practice
estimates produced by the transparent rules below, so that every number can be traced and
compared across tests. The scale follows the TOEFL iBT score reporting introduced on
January 21, 2026: section and overall scores from 1 to 6 in half-band steps.

## Reading and Listening (machine-scored)

1. Every administered item is worth 1 point. Each Complete-the-Words blank is one item.
   A candidate always answers 50 Reading and 47 Listening items (Part 1 + one Part 2 module),
   matching the official item counts.
2. **Adaptive routing (practice approximation).** Part 1 is the same for everyone. With at least
   60% correct in Part 1, Part 2 is the *upper* (harder) module; otherwise the *lower* (easier)
   module. ETS's real multistage algorithm is proprietary; this rule is a transparent stand-in.
   The **fixed form** always uses the upper module so results across tests are comparable.
3. **Path weighting.** Correct answers in the lower module count 0.75 points.
4. **Difficulty adjustment.** The same raw result means less on an easier test:
   intermediate −8, upper-intermediate −4, advanced 0, very advanced +4 percentage points.
5. The adjusted percentage is converted with the band table below.
6. A candidate routed to the lower module cannot receive more than band 4.5.

| Adjusted % | Band | CEFR |
|-----------:|-----:|------|
| 94+ | 6.0 | C2 |
| 87+ | 5.5 | C1 |
| 78+ | 5.0 | C1 |
| 69+ | 4.5 | B2 |
| 59+ | 4.0 | B2 |
| 48+ | 3.5 | B1 |
| 37+ | 3.0 | B1 |
| 27+ | 2.5 | A2 |
| 18+ | 2.0 | A2 |
| 9+ | 1.5 | A1 |
| 0+ | 1.0 | A1 |

## Writing (rule-based estimate)

Raw score = Build a Sentence (10 × 1 point, exact order) + Email (0–5) + Academic Discussion (0–5),
out of 20, converted with the same table. The Email and Discussion estimates come from the rubrics
in `data/rubrics/rubrics.json`:

* **Email** — task fulfilment 36% (each of the three required points detected through topic
  keywords), organisation 16% (greeting, paragraphs, closing, linking), register and politeness
  12%, grammar 20%, vocabulary 16%. Caps: no point covered → max 1.5; one point → max 2.5;
  fewer than 50 words → max 2.5; fewer than 75 → max 3.5.
* **Academic Discussion** — relevance and contribution 38% (clear position, reason, example,
  reference to a classmate, topic words, no copying from the posts), organisation 20%, grammar
  22%, vocabulary 20%. Caps by length: < 30 words → 1.5, < 60 → 2.5, < 90 → 3.5.
* Grammar is estimated from about 45 common learner-error patterns per 100 words, plus sentence
  complexity; vocabulary from lexical diversity and academic-word use.
* You can replace either estimate with your own rubric rating on the review page.

Limitations: the checker recognises frequent error patterns only and cannot judge the quality of
ideas as a trained rater does. Always compare your response with the sample answer.

## Speaking (estimate, with a confidence label)

Raw score = 7 Listen-and-Repeat + 4 Interview items, each 0–5, out of 55.

* **Measured offline from the recording:** speaking time, start delay, number and length of
  pauses, share of silence, estimated syllable rate.
* **Words:** from a transcript (typed by you, or from the optional browser speech service, which
  is online and off by default) or, for Listen and Repeat, from the words you mark as missed.
* **Listen and Repeat:** 70% word accuracy, 30% fluency.
* **Interview:** delivery, language use and topic development weighted equally; your own
  rubric ratings can be blended in.
* Each item shows its confidence: *good* (transcript available), *self-reported*, or *low*
  (timing only; interview estimates are capped at 3.5 in that case).

## Overall

The mean of the four section bands, rounded to the nearest half band (as ETS reports it).
An approximate 0–120 range is shown using ETS's published comparison table.
