# TOEFL iBT Prep 2026 — free offline practice (TOEFL Ready Lab)

A free practice app for the **new TOEFL iBT format (from January 21, 2026)**: Reading, Listening, Writing and Speaking, scored on the 1–6 band scale. It runs on Windows and works **without internet**.

> Independent study tool — not affiliated with or endorsed by ETS. TOEFL and TOEFL iBT are registered trademarks of ETS. All questions, passages and recordings are original. Scores are practice estimates, not official ETS scores.

## ⬇ Download

1. Go to **[Releases](../../releases/latest)** and download **`TOEFL_IBT_Prep_2026.zip`**.
2. **Unblock the zip before you unzip it** (important — see below): right-click the zip → **Properties** → tick **Unblock** at the bottom → **OK**.
3. Unzip it. You get one folder, `TOEFL_IBT_Prep`.
4. Double-click **`START_TOEFL.bat`**. The app opens in your browser (Edge or Chrome).
5. Keep the small server window open while you practise. Allow the microphone for the Speaking section.

Windows 10 or 11. Nothing to install. No internet needed after the download.

### ⚠ "Smart App Control blocked…" — what to do

Windows 11 marks every downloaded file as "from the internet". On PCs where **Smart App Control** is on, Windows then refuses to run `START_TOEFL.bat`, and there is no "Run anyway" button. The app is not damaged; Windows just needs to know you trust the file.

- **Fix:** delete the unzipped folder, then right-click **`TOEFL_IBT_Prep_2026.zip` → Properties → tick Unblock → OK**, and unzip it again. `START_TOEFL.bat` will now start normally.
- **Alternative:** open the unzipped folder, go into **`server`**, and double-click **`ToeflServer.exe`**. It starts the app and opens your browser.
- If you see the older **SmartScreen** message ("Windows protected your PC") instead, choose **More info → Run anyway**.

The local server is built from `server/ToeflServer.cs`, which is included, so you can see exactly what it does.

## What's inside

- **50 full practice tests** in four levels (intermediate → very advanced), with adaptive and fixed forms
- **All 12 task types** of the 2026 test: Complete the Words, Read in Daily Life, Read an Academic Passage, Listen and Choose a Response, Listen to a Conversation, Listen to an Announcement, Listen to an Academic Talk, Build a Sentence, Write an Email, Write for an Academic Discussion, Listen and Repeat, Take an Interview
- **Exam mode** (strict timing) and **Study mode** (check answers, replay audio, read transcripts)
- Explanations for every question, sample answers for writing, model answers for speaking
- Skill practice by task type, a full mock exam, vocabulary builder with spaced repetition, performance analytics, history and backups
- Your progress stays on your computer, inside the app folder

Full instructions are in [`README.txt`](README.txt).

## ⭐ Want more practice? The Pro Pack

The free app stays free. If you want more, the optional **[TOEFL Ready Lab Pro Pack](https://toeflreadylab.gumroad.com/l/toefl-pro-pack)** adds:

- **10 extra full practice tests (Tests 51–60)** that appear right inside this app (needs v1.1 or newer)
- **Study Plans** (56 pages): day-by-day 2-, 4- and 8-week plans for bands 3.5, 4.5 and 5.5+
- **Writing Guide** (44 pages) with 20 model answers and band comments
- **Speaking Toolkit** (28 pages) with 60 MP3 drills

👉 **[Get the Pro Pack on Gumroad](https://toeflreadylab.gumroad.com/l/toefl-pro-pack)**

## Videos

Video guides are on the **TOEFL Ready Lab** YouTube channel: how to use the app, and a 12-part series explaining every task of the new TOEFL iBT.

## Questions and feedback

Please open an [issue](../../issues) on this page.
