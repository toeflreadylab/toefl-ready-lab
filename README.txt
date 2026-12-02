TOEFL iBT PREP 2026 - PORTABLE PRACTICE PLATFORM
================================================

An offline practice platform for the TOEFL iBT in the format used since January 21, 2026:
Reading, Listening, Writing and Speaking, scored on the 1-6 band scale.

This is an independent study tool. It is not affiliated with or endorsed by ETS.
TOEFL and TOEFL iBT are registered trademarks of ETS. All questions, passages and recordings
are original. All scores are PRACTICE ESTIMATES, not official ETS scores.


1. STARTING THE APPLICATION
---------------------------
1. Double-click START_TOEFL.bat.
2. A small window called "TOEFL iBT Prep server" opens minimised in the taskbar, and the
   application opens in Microsoft Edge (or Google Chrome).
3. Keep that server window open while you practise. Close it (or use Settings > Stop the local
   server) when you have finished. It also stops by itself after 45 minutes without use.

Nothing has to be installed. No internet connection is needed. It works on Windows 10 and 11.
If the browser asks for permission to use the microphone, choose Allow (needed for Speaking).

Copying to another PC: copy the whole TOEFL_IBT_Prep folder (for example to a USB drive) and
double-click START_TOEFL.bat on the other computer. Your progress travels with the folder.

Do not open app\index.html directly - always start with START_TOEFL.bat.


2. USING IT
-----------
Dashboard             Your estimated score, section averages, progress chart, recommended next test.
Practice Tests        All tests with difficulty, status, last score, Start / Resume / Retake.
Full Mock Examination A complete test in strict exam conditions.
Reading/Listening/
Writing/Speaking      Practise one task type at a time (for example only Academic Talks).
Practice
Vocabulary Builder    Academic words, campus expressions, collocations, phrasal verbs,
                      transitions, formal/informal pairs and the key words of every test, each with
                      pronunciation, definition, example, synonyms, collocations and Persian.
                      Spaced-repetition review. Select any word in a passage or transcript to save it.
Performance Analytics Trends, accuracy by question type, skill and topic, writing and speaking trends.
Test History          Every attempt; open the full review, delete, export CSV.
Settings              Theme, text size, microphone test, transcription option, backup and restore.

Modes
  Exam mode   Strict timing, each recording plays once, no answers or transcripts until the end.
  Study mode  Flexible timing, check answers as you go, replay audio, read transcripts.

Forms
  Adaptive    Your Part 1 result decides whether Part 2 of Reading and Listening is the easier or
              the harder module, as in the real test (practice approximation of ETS's method).
  Fixed       Everyone gets the harder Part 2, so results are comparable between tests.

Difficulty: Tests 1-10 intermediate, 11-25 upper-intermediate, 26-40 advanced,
41-50 very advanced.

During a test your answers are saved every few seconds. If you close the window or the PC
restarts, open the app again and choose Resume.

After a test you get: section bands and an overall band, CEFR level, an approximate 0-120 range,
the adaptive path taken, accuracy by question type and skill, every question with the correct
answer and explanation, listening audio with transcripts, your writing with error highlighting,
a sample answer and detailed feedback, and your speaking recordings next to model answers.


3. ABOUT SPEAKING AND SPEECH RECOGNITION
---------------------------------------
Your spoken answers are recorded and analysed OFFLINE for timing: how long you spoke, pauses,
and speaking rate. Recognising the exact words you said reliably requires an online speech
service, so by default the app does not do it. Instead, on the review page you can:
  - listen to your recording and type what you said, or
  - for Listen and Repeat, click the words you missed,
and the app then gives grammar, vocabulary, accuracy and development feedback.
Optional: Settings > "Browser speech service" turns on automatic transcription. This sends your
voice to Microsoft or Google over the internet and is therefore off by default.


4. YOUR DATA AND BACKUPS
-----------------------
database\store        your history, settings, saved words and unfinished tests (JSON files)
database\recordings   your speaking recordings
backups               automatic backups after each completed test, and manual backups
Settings > Backup and restore: back up now, restore a backup, export/import a file.


5. IF THE APPLICATION DOES NOT START
------------------------------------
- "The local server could not be prepared": server\ToeflServer.exe is missing. It is rebuilt
  automatically with the C# compiler that is part of Windows (.NET Framework 4); if that also
  fails, copy the folder again from the original source.
- A blank page or "Please start with START_TOEFL.bat": you opened index.html directly.
- The browser does not open: open http://localhost:8765/app/index.html yourself in Edge or Chrome.
  (If port 8765 is busy, the next free port is used; the server window shows the address.)
- No sound: check the volume, headphones and that the "audio" folder was copied completely.
- Microphone refused: click the microphone icon in the address bar and allow it for localhost,
  then choose your microphone in Settings.
- Windows SmartScreen warning about ToeflServer.exe: it is a small local web server built from
  server\ToeflServer.cs (source included). Choose "More info" > "Run anyway", or delete
  ToeflServer.exe and START_TOEFL.bat will rebuild it from the source on this computer.


6. FOLDERS
----------
START_TOEFL.bat       launcher
app\                  the application (HTML, CSS, JavaScript)
data\tests\           the practice tests (content and answer keys in separate files)
data\vocabulary\      vocabulary bank        data\rubrics\  scoring rubrics
audio\                all recordings (MP3), one folder per test
server\               local server (ToeflServer.exe and its source)
documentation\        AUTHORING_GUIDE.md, SCORING_METHOD.md
reports\              quality-assurance and final reports
content_source\, tools\  editable source of the tests and the build tools (only needed to change content)
