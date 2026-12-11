# CamTech Book Club: Attendance System v2

This folder has two parts:

- `site/`: the web pages. Put these on GitHub Pages (or wherever the old pages were).
- `apps-script/Code.gs`: the backend that saves to Google Sheets.

## Pages

| Page | What it is |
|---|---|
| `index.html?track=student` | Student RSVP form (also the default for `index.html`) |
| `index.html?track=staff` | Staff RSVP form |
| `dashboard.html?track=student` / `?track=staff` | Organiser dashboard (needs the password) |
| `staff.html`, `student-dashboard.html`, `staff-dashboard.html`, `admin.html` | Old links. They now forward to the new pages, so links already shared still work. |

`admin_OLD.html` has been removed.

## Setup (about 15 minutes)

**1. Add the new backend to your Google Sheet**

1. Open the Google Sheet. Go to **Extensions → Apps Script**.
2. Make a copy of the old code first (paste it into a text file), in case you need it again.
3. Replace everything in `Code.gs` with the new `apps-script/Code.gs`. Click **Save**.
   - Do **not** change the old deployment yet. It keeps serving the old pages until step 4.

**2. Set the password and options**

Go to **Project Settings (gear icon) → Script Properties → Add script property**:

| Property | Value |
|---|---|
| `ADMIN_KEY` | **Required.** A long password for organisers (12+ characters). |
| `TELEGRAM_BOT_TOKEN` | Optional. Your bot token from @BotFather. Turns on announcements and checks Telegram users. |
| `TELEGRAM_CHAT_STUDENT` | Optional. Chat or group ID for student announcements. |
| `TELEGRAM_CHAT_STAFF` | Optional. Chat or group ID for staff announcements. |
| `OLD_SCRIPT_URL` | Optional. The old `/exec` link, only to copy old data across (step 3). |

**3. Create the sheets and copy old data**

1. In the editor, choose the function `setup` and click **Run**. Allow the permissions it asks for.
   This adds four tabs: `Sessions`, `Votes`, `Feedback`, `Archive`. Your old tabs are not touched.
2. To keep old records: set `OLD_SCRIPT_URL`, choose `importFromOldApi`, and click **Run**.
   The log shows how many sessions and replies were copied.
   - If someone answered more than once, only their last answer is kept.
   - Old ratings were labelled "rate past session", so each one is saved under the session **before** the one it was sent with.
   - Old sessions made in `admin.html` (named just "Session 3" with no Student/Staff label) are skipped, because they never showed on the RSVP pages.

**4. Deploy**

1. Click **Deploy → New deployment → Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
2. Copy the new `/exec` link.
3. Open `site/config.js` and paste the link into `SCRIPT_URL`.
4. Upload everything in `site/` to the website, replacing the old files.
5. Open `dashboard.html`, log in with `ADMIN_KEY`, and add a test session. Then vote once on `index.html` to check it works.

When everything works, you can archive the old deployment (**Deploy → Manage deployments**).

## What changed

**Security**
- The dashboard needs a password. The server checks it for every change, so copying the script link no longer lets anyone edit or delete.
- After 10 wrong passwords in 10 minutes, logins stop for 10 minutes. (Someone could use this to lock you out for a while, but they still cannot change data.)
- Names, reasons and comments are always shown as plain text, so code typed into the form cannot run on the dashboard.
- The public link only returns session details (book, date, place). Names and reasons are only sent to a logged-in organiser.
- Everything is stored as plain text in the sheet, so a name like `=IMPORTXML(...)` is never run as a formula. The CSV is protected the same way for Excel.
- If `TELEGRAM_BOT_TOKEN` is set, Telegram users are checked with Telegram's signature, so their identity cannot be faked.

**Correct data**
- Each reply has its own ID. Edit and delete use the ID, so they always affect the right person, even if rows move.
- One answer per person per session. A new answer replaces the old one. People are matched by Telegram account when available, otherwise by name (ignoring capitals and extra spaces).
- Ratings are saved under the session being rated, not the current one.
- "Saved" only shows after the server confirms it. Errors are shown in plain words.
- "Clear history" now removes sessions, replies and ratings for that track, so it really starts again at Session 1. It asks you to type `CLEAR STUDENT` or `CLEAR STAFF` first.
- Deleted rows are copied to the `Archive` tab first, so nothing is lost by mistake.
- The banner no longer says "canceled" after one reply. It waits for 5 replies. Then it says **confirmed**, **not confirmed yet** (it depends on the "Not Sure" replies), or **low turnout**. You can change these numbers in `config.js`.
- The "Continue chapter" and "Continue page" fields are now saved and shown on the RSVP page.

**Easier to maintain**
- One RSVP page and one dashboard serve both tracks, instead of four copies.
- Times, places, colours and limits are set in one file: `config.js`.
- The dashboard refreshes every 30 seconds (it was 10), and pauses while a pop-up is open or the tab is hidden.
- New: average rating per session, a Delete session button, a "TG" tag on Telegram-checked replies, and a CSV export that includes the book and date.

## Notes

- `camtech_logo.png` was not in the zip. Add it to `site/` if you want the logo shown.
- The organiser password is stored in the browser only for the current tab, unless "Remember on this device" is ticked. Don't tick it on shared computers.
- To change the password, change `ADMIN_KEY` in Script Properties. Everyone gets logged out and must log in with the new one.
