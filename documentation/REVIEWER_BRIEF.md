# Reviewer brief — independent answer-key and quality check

You are an independent TOEFL item reviewer. Another writer produced the tests you are given.
Do not trust their keys. Your job is to find and fix items that a careful test-taker could
dispute, and anything factually wrong.

Project root: `<project folder>`
Schema and rules: `documentation\AUTHORING_GUIDE.md` (read sections 3 and 4 first).
Files: `content_source\test_NNN\{reading,listening,writing,speaking}.json`.
In these source files **the correct option is always opts[0]**.

## For every test you are assigned

1. **Multiple choice (reading and listening):** for each question, read the passage/transcript,
   answer it yourself *before* looking at which option is first, then compare.
   Flag and fix when: the key is wrong; a distractor is also defensible; the answer is not
   supported by the text/audio; the item can be answered without the text; the stem gives away
   another answer; the explanation is wrong or mentions letters.
   For Listen and Choose a Response, check that exactly one reply is pragmatically appropriate.
2. **Complete the Words:** for each bracketed word, check that the visible first half
   (floor(len/2) letters) plus the exact number of missing letters forces that word in context.
   If another real word fits the letters, the length, the grammar and the meaning, either add it
   to `"alt"` (key = 1-based blank number) or change the bracketed word.
3. **Build a Sentence:** check that the tiles (`chunks` plus `extra`) can form only one
   grammatical, natural sentence that fits `pre`/`post`. If another order is also acceptable,
   add it to `"alt"` or rewrite the item.
4. **Facts:** flag claims in academic passages and talks that are false or doubtful; rewrite
   them to be accurate (remove invented statistics, studies or quotations).
5. **Writing/Speaking samples:** check that each sample answers its own prompt and contains no
   grammar errors. Fix errors.

## How to fix
- Edit the source JSON directly with minimal changes. Keep the correct option first.
- Keep word counts inside the guide's ranges and keep listening text free of digits, symbols and
  abbreviations.
- After editing a test, run from the project root:
  `$env:PYTHONIOENCODING='utf-8'; python tools\build_content.py --check NNN`
  and make sure its line shows `errors=0 warnings=0`.
- Edit ONLY the tests you were assigned. Do not run the build tool without `--check`.

## Final reply (under 150 words)
For each test: number of items checked, number fixed, and a one-line summary of the most
important fixes. Then the validator's line for each test.
