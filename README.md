# CamTech Book Club: Attendance System v3

The website (on Vercel) plus a Google Apps Script backend that saves everything to one Google Sheet.

## Links

| Who | Link |
|---|---|
| Students: reply (RSVP) | `https://camtech-bookclub.vercel.app/` |
| Staff: reply (RSVP) | `https://camtech-bookclub.vercel.app/?track=staff` (old link `staff.html` still works) |
| Rate a session | `https://camtech-bookclub.vercel.app/feedback.html?track=student` (or `track=staff`) |
| Check in at the session | QR code from the dashboard (`checkin.html?...`) |
| Organisers | `https://camtech-bookclub.vercel.app/dashboard.html` (old links still work) |

## What it does

- **RSVP:** people say if they will come. Only upcoming sessions are open. One answer per person per session; a new answer replaces the old one.
- **Check-in:** at the session, open **Check-in QR & walk-ins** on the dashboard and show the QR. People scan it and tap "I'm here". It only works on the session day and needs the 6-digit code in the QR. Organisers can also tick "Came" in the table or add walk-ins.
- **Feedback:** a separate page to rate a session (1–5 stars + comment) on the day or after.
- **Dashboard:** replies, who came, no-shows, walk-ins, ratings; search and sort; a **Members** view with show-up rate and streak; **Deleted items** with Restore; CSV export; **Semester report** (per session or per member, for a date range).
- **English / Khmer** switch on the RSVP, feedback and check-in pages.
- **Student/Staff ID** (optional) keeps two people with the same name apart.
- **Telegram (optional):** announcement when a session is created, a reminder the day before, and a "please rate" message the day after.

## Files

| File | What it is |
|---|---|
| `index.html`, `rsvp.js` | RSVP page (both tracks) |
| `feedback.html`, `feedback.js` | Feedback page |
| `checkin.html`, `checkin.js` | Check-in page |
| `dashboard.html`, `dashboard.js` | Organiser dashboard |
| `config.js` | **Settings, including the backend link** |
| `common.js`, `public.js`, `i18n.js`, `*.css` | Shared code, translations and styles |
| `staff.html`, `student-dashboard.html`, `staff-dashboard.html`, `admin.html` | Old links that forward to the new pages |
| `apps-script/Code.gs` | The backend. Not served by Vercel (see `.vercelignore`) |
| `tests/` | Backend tests and the config check. Run `npm test` |
| `vercel.json`, `robots.txt` | Security headers; keeps the dashboard out of search engines |

## Backend setup (first time, Fedora terminal)

```bash
alias clasp='npx -y @google/clasp@2.4.2'
clasp login
mkdir -p ~/bookclub-script && cd ~/bookclub-script
clasp create --type sheets --title "CamTech Book Club Attendance" --rootDir .
cp ~/Downloads/camtech-bookclub/apps-script/Code.gs Code.js
python3 -c "
import json; m=json.load(open('appsscript.json'))
m['webapp']={'executeAs':'USER_DEPLOYING','access':'ANYONE_ANONYMOUS'}
m['runtimeVersion']='V8'; m['timeZone']='Asia/Phnom_Penh'
json.dump(m,open('appsscript.json','w'),indent=2)"
clasp push -f
clasp open
```

In the browser that opens:

1. **Project Settings → Script Properties**, add:
   - `ADMIN_KEY`: organiser password (12+ characters). It also makes the check-in codes, so changing it changes the codes.
   - `SITE_URL`: `https://camtech-bookclub.vercel.app/`
   - Optional: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_STUDENT`, `TELEGRAM_CHAT_STAFF`
2. In the editor, run **`setup`** and allow the permissions.
3. Optional, for Telegram reminders: run **`installReminderTrigger`** once.

Then deploy and connect the website:

```bash
clasp deploy -d "bookclub"
clasp deployments            # copy the AKfycb... ID of the new deployment
DEPLOY_ID="AKfycb...";  NEW_URL="https://script.google.com/macros/s/$DEPLOY_ID/exec"
curl -sL "$NEW_URL?action=health"; echo      # {"ok":true,"version":3}

cd ~/Downloads/camtech-bookclub
sed -i -E "s#SCRIPT_URL: \"[^\"]*\"#SCRIPT_URL: \"$NEW_URL\"#" config.js
npm run check-config
git commit -am "Set Apps Script link" && git push
```

## Updating the backend later (keeps the same link)

```bash
cd ~/bookclub-script
cp ~/Downloads/camtech-bookclub/apps-script/Code.gs Code.js
clasp push -f
clasp deploy -i "$DEPLOY_ID" -d "update"     # same ID, so config.js does not change
```

After updating from v2, run **`setup`** once in the editor. It adds the new `Checkins` sheet and the new columns. Old data is kept.

## Notes

- **The GitHub "config" check fails while `SCRIPT_URL` is empty.** That is on purpose, so you notice before students do.
- The organiser password is kept only for the browser tab, unless "Remember on this device" is ticked. Don't tick it on shared computers.
- 30 wrong passwords in 10 minutes pause logins for 10 minutes. Data is never at risk.
- Everything deleted goes to the `Archive` sheet first and can be restored from **Deleted items**.
- To add a logo, put `camtech_logo.png` in the repo and add an `<img>` to the page headers.
