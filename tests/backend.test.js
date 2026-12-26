// Backend tests: run the real apps-script/Code.gs against a fake Google Sheet.
// Run with: node tests/backend.test.js
const assert = require("assert");
const crypto = require("crypto");
const { createEnv } = require("./gas-mock");

const BOT = "123456:TEST_TOKEN";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const day = n => { const d = new Date(today + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function setupEnv(props) {
  const env = createEnv(Object.assign({ ADMIN_KEY: "s3cret-key", TELEGRAM_BOT_TOKEN: BOT, TELEGRAM_CHAT_STUDENT: "-100111",
                                        SITE_URL: "https://camtech-bookclub.vercel.app/" }, props || {}));
  const post = body => JSON.parse(env.ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  const get = p => JSON.parse(env.ctx.doGet({ parameter: p }).getContent());
  const admin = (action, extra) => post(Object.assign({ action, key: "s3cret-key", track: "student" }, extra));
  const vote = extra => post(Object.assign({ action: "vote", track: "student" }, extra));
  return { env, post, get, admin, vote };
}

const { env, post, get, admin, vote } = setupEnv();
env.ctx.setup();
const S = n => "Student - Session " + n;

t("health and empty public read", () => {
  assert.strictEqual(get({ action: "health" }).version, 6);
  const r = get({ track: "student" });
  assert.deepStrictEqual(r.sessions, []); assert.strictEqual(r.today, today);
});

t("admin actions need the key", () => {
  assert.strictEqual(post({ action: "list", track: "student" }).code, "unauthorized");
  assert.strictEqual(post({ action: "setAttendance", key: "nope" }).code, "unauthorized");
});

t("create sessions: past, today, next week; announce uses SITE_URL", () => {
  const a = admin("saveSession", { title: "Past Book", author: "A", date: day(-7), broadcast: true });
  assert.strictEqual(a.session, S(1)); assert.strictEqual(a.telegram.sent, true);
  assert.ok(env.fetches[0].opts.payload.includes("https://camtech-bookclub.vercel.app/?track=student"));
  admin("saveSession", { title: "Today Book", author: "B", date: today, chapter: "Ch 3", pages: "40-60" });
  admin("saveSession", { title: "Next Book", author: "C", date: day(7) });
  admin("saveSession", { title: "Later Book", author: "D", date: day(14) });
  const pub = get({ track: "student" });
  assert.strictEqual(pub.sessions.length, 4);
  assert.strictEqual(pub.activeSession, S(2), "current = next session not yet past (today counts)");
  assert.strictEqual(pub.votes, undefined);
});

t("voting only on today/upcoming sessions", () => {
  assert.strictEqual(vote({ session: S(1), user: "A", status: "I'll Attend" }).ok, false);
  assert.strictEqual(vote({ session: S(3), user: "A", status: "I'll Attend" }).ok, true);
});

t("member ID keeps two people with the same name apart", () => {
  vote({ session: S(3), user: "Sokha Chan", memberId: "s-001", status: "I'll Attend" });
  vote({ session: S(3), user: "Sokha Chan", memberId: "S-002", status: "Can't Attend", reason: "Exam" });
  const mine = admin("list").votes.filter(v => v.user === "Sokha Chan");
  assert.strictEqual(mine.length, 2);
  assert.deepStrictEqual(mine.map(v => v.memberId).sort(), ["S-001", "S-002"]);
  const r = vote({ session: S(3), user: "sokha chan", memberId: "S-001", status: "Not Sure Yet" });
  assert.strictEqual(r.updated, true, "same ID updates");
});

t("adding an ID later updates the earlier name-only answer", () => {
  vote({ session: S(3), user: "Dara Sok", status: "Not Sure Yet" });
  const r = vote({ session: S(3), user: "Dara Sok", memberId: "S-777", status: "I'll Attend" });
  assert.strictEqual(r.updated, true);
  const d = admin("list").votes.filter(v => v.user === "Dara Sok");
  assert.strictEqual(d.length, 1); assert.strictEqual(d[0].memberId, "S-777");
});

t("feedback only for today/past sessions, one per person", () => {
  assert.strictEqual(post({ action: "feedback", track: "student", session: S(3), user: "A", rating: "5" }).ok, false);
  assert.strictEqual(post({ action: "feedback", track: "student", session: S(1), user: "A", rating: "" }).ok, false);
  assert.strictEqual(post({ action: "feedback", track: "student", session: S(1), user: "Vanna", rating: "4", comment: "Good talk" }).updated, false);
  assert.strictEqual(post({ action: "feedback", track: "student", session: S(1), user: "vanna", rating: "5" }).updated, true);
  const fb = admin("list").feedback;
  assert.strictEqual(fb.length, 1); assert.strictEqual(fb[0].rating, 5); assert.strictEqual(fb[0].comment, "Good talk");
});

t("check-in needs the right code and the session day", () => {
  const list = admin("list");
  const s2 = list.sessions.find(s => s.session === S(2));
  const s3 = list.sessions.find(s => s.session === S(3));
  assert.match(s2.checkinCode, /^\d{6}$/);
  assert.notStrictEqual(s2.checkinCode, s3.checkinCode);
  const ci = extra => post(Object.assign({ action: "checkIn", track: "student", session: S(2), user: "Bopha" }, extra));
  assert.strictEqual(ci({ code: "000000" === s2.checkinCode ? "111111" : "000000" }).ok, false);
  assert.strictEqual(post({ action: "checkIn", track: "student", session: S(3), user: "Bopha", code: s3.checkinCode }).ok, false, "not on session day");
  assert.strictEqual(ci({ code: s2.checkinCode }).already, false);
  assert.strictEqual(ci({ code: s2.checkinCode }).already, true);
  const c = admin("list").checkins;
  assert.strictEqual(c.length, 1); assert.strictEqual(c[0].method, "self");
  // A different password gives different codes.
  const other = setupEnv({ ADMIN_KEY: "different" });
  other.env.ctx.setup();
  other.admin = (a, e) => other.post(Object.assign({ action: a, key: "different", track: "student" }, e));
  other.admin("saveSession", { title: "X", author: "Y", date: today });
  other.admin("saveSession", { title: "X", author: "Y", date: today });
  assert.notStrictEqual(other.admin("list").sessions.find(s => s.session === S(2)).checkinCode, s2.checkinCode);
});

t("organiser marks attendance for a reply and a walk-in, and unmarks", () => {
  vote({ session: S(2), user: "Kanha", status: "I'll Attend" });
  const v = admin("list").votes.find(x => x.user === "Kanha");
  assert.strictEqual(admin("setAttendance", { session: S(2), voteId: v.id, attended: true }).ok, true);
  assert.strictEqual(admin("setAttendance", { session: S(2), voteId: v.id, attended: true }).ok, true, "twice is fine");
  admin("setAttendance", { session: S(2), user: "Walk In Person", memberId: "w1", attended: true });
  let c = admin("list").checkins.filter(x => x.session === S(2));
  assert.strictEqual(c.length, 3);
  assert.ok(c.find(x => x.user === "Kanha").method === "organiser");
  admin("setAttendance", { session: S(2), voteId: v.id, attended: false });
  c = admin("list").checkins.filter(x => x.session === S(2));
  assert.strictEqual(c.length, 2);
});

t("text is cleaned and stored as plain text", () => {
  vote({ session: S(3), user: "<img src=x onerror=alert(1)>", status: "Can't Attend", reason: "=HYPERLINK(\"x\")\nexam", comment: "a".repeat(2000) });
  const v = admin("list").votes.find(x => x.user.startsWith("<img"));
  assert.strictEqual(v.reason, "=HYPERLINK(\"x\") exam"); assert.strictEqual(v.comment.length, 500);
});

t("edit and delete by ID even after rows move", () => {
  let list = admin("list");
  const target = list.votes.find(v => v.user === "Dara Sok");
  const first = list.votes[0];
  assert.notStrictEqual(first.id, target.id);
  assert.strictEqual(admin("deleteVote", { id: first.id }).ok, true);
  assert.strictEqual(admin("editVote", { id: target.id, user: "Dara Sok", memberId: "S-777", status: "Can't Attend", reason: "Sick" }).ok, true);
  list = admin("list");
  assert.strictEqual(list.votes.find(v => v.id === target.id).status, "Can't Attend");
  assert.strictEqual(admin("deleteVote", { id: first.id }).ok, false);
});

t("deleted reply shows in archive and can be restored", () => {
  const arch = admin("listArchive").batches;
  const b = arch.find(x => x.reason.startsWith("Deleted reply"));
  assert.ok(b); assert.strictEqual(b.counts.Votes, 1);
  const before = admin("list").votes.length;
  const r = admin("restoreBatch", { batch: b.batch });
  assert.strictEqual(r.restored, 1);
  assert.strictEqual(admin("list").votes.length, before + 1);
  assert.strictEqual(admin("restoreBatch", { batch: b.batch }).ok, false, "cannot restore twice");
  assert.ok(admin("listArchive").batches.find(x => x.batch === b.batch).restoredAt);
});

t("telegram initData verified; forged rejected", () => {
  const user = JSON.stringify({ id: 777, first_name: "Bopha" });
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAA", user };
  const check = Object.keys(fields).sort().map(k => k + "=" + fields[k]).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(BOT).digest();
  const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  const initData = new URLSearchParams(Object.assign({}, fields, { hash })).toString();
  assert.strictEqual(vote({ session: S(4), user: "Bopha", status: "I'll Attend", tgInitData: initData }).verifiedTelegram, true);
  assert.strictEqual(vote({ session: S(4), user: "Bopha K", status: "Not Sure Yet", tgInitData: initData }).updated, true);
  assert.strictEqual(vote({ session: S(4), user: "X", status: "I'll Attend", tgInitData: initData.replace("Bopha", "Evil") }).verifiedTelegram, false);
});

t("delete session archives everything; restore brings it all back", () => {
  const before = admin("list");
  const n = { v: before.votes.filter(x => x.session === S(2)).length, c: before.checkins.filter(x => x.session === S(2)).length };
  const r = admin("deleteSession", { session: S(2) });
  assert.strictEqual(r.removedVotes, n.v); assert.strictEqual(r.removedCheckins, n.c);
  assert.ok(!admin("list").sessions.some(s => s.session === S(2)));
  const res = admin("restoreBatch", { batch: r.batch });
  assert.strictEqual(res.skipped, 0);
  const after = admin("list");
  assert.ok(after.sessions.some(s => s.session === S(2)));
  assert.strictEqual(after.votes.filter(x => x.session === S(2)).length, n.v);
  assert.strictEqual(after.checkins.filter(x => x.session === S(2)).length, n.c);
});

t("reminders: tomorrow reminder only (no rating request)", () => {
  admin("saveSession", { title: "Tomorrow Book", author: "E", date: day(1) });
  admin("saveSession", { title: "Yesterday Book", author: "F", date: day(-1) });
  env.fetches.length = 0;
  const log = env.ctx.sendReminders();
  assert.strictEqual(log.length, 1, log.join("\n"));
  const texts = env.fetches.map(f => JSON.parse(f.opts.payload).text);
  assert.ok(texts.some(x => x.includes("is tomorrow") && x.includes("Tomorrow Book")));
  assert.ok(!texts.some(x => x.includes("feedback.html")), "no link to the removed rating page");
  env.ctx.installReminderTrigger();
  env.ctx.installReminderTrigger();
  assert.strictEqual(env.ctx.ScriptApp.getProjectTriggers().length, 1, "no duplicate triggers");
});

t("clear track needs confirmation, resets, and can be undone", () => {
  admin("saveSession", { title: "Staff Book", author: "B", date: day(3), track: "staff" });
  assert.strictEqual(admin("clearTrack", { confirm: "yes" }).ok, false);
  const r = admin("clearTrack", { confirm: "CLEAR STUDENT" });
  assert.strictEqual(get({ track: "student" }).sessions.length, 0);
  assert.strictEqual(get({ track: "staff" }).sessions.length, 1);
  admin("restoreBatch", { batch: r.batch });
  assert.ok(get({ track: "student" }).sessions.length >= 5);
});

t("sheets made by version 2 get the new columns and keep their data", () => {
  const e2 = createEnv({ ADMIN_KEY: "k" });
  const ss = e2.ctx.SpreadsheetApp.getActiveSpreadsheet();
  const v2 = {
    Sessions: [["track", "number", "session", "title", "author", "chapter", "pages", "date", "time", "location", "createdAt", "updatedAt"],
               ["student", "1", S(1), "Old", "Au", "", "", day(5), "", "", "x", "x"]],
    Votes: [["id", "createdAt", "updatedAt", "track", "session", "user", "userKey", "telegramId", "status", "reason", "comment"],
            ["v1", "x", "x", "student", S(1), "Old Member", "name:old member", "", "I'll Attend", "", ""]],
    Feedback: [["id", "createdAt", "updatedAt", "track", "session", "user", "userKey", "telegramId", "rating"]],
    Archive: [["archivedAt", "reason", "sheet", "data"]]
  };
  Object.entries(v2).forEach(([name, rows]) => { const sh = ss.insertSheet(name); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); });
  const p2 = b => JSON.parse(e2.ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent());
  const l = p2({ action: "list", key: "k", track: "student" });
  assert.strictEqual(l.ok, true, JSON.stringify(l));
  assert.strictEqual(l.votes[0].user, "Old Member"); assert.strictEqual(l.votes[0].memberId, "");
  assert.strictEqual(ss.getSheetByName("Votes").data[0][11], "memberId");
  const r = p2({ action: "vote", track: "student", session: S(1), user: "old member", status: "Can't Attend", reason: "Busy" });
  assert.strictEqual(r.updated, true);
});

t("login lockout after many wrong passwords", () => {
  for (let i = 0; i < 30; i++) post({ action: "login", key: "bad" + i });
  assert.strictEqual(post({ action: "login", key: "s3cret-key" }).code, "locked");
});

t("school email: added to the reply, copied to attendance, wrong domain refused", () => {
  const e = setupEnv(); e.env.ctx.setup();
  e.admin("saveSession", { title: "Email Book", author: "A", date: today });
  assert.strictEqual(e.vote({ session: S(1), user: "Sok Dara", email: "x@gmail.com", status: "I'll Attend" }).ok, false);
  e.vote({ session: S(1), user: "Sok Dara", status: "Not Sure Yet" });
  assert.strictEqual(e.vote({ session: S(1), user: "Sok Dara", email: "Sok.Dara", status: "I'll Attend" }).updated, true, "email added to the earlier answer");
  e.vote({ session: S(1), user: "Sok Dara", email: "other.dara@camtech.edu.kh", status: "I'll Attend" });
  let d = e.admin("list");
  assert.deepStrictEqual(d.votes.map(v => v.email).sort(), ["other.dara@camtech.edu.kh", "sok.dara@camtech.edu.kh"], "same name, different email = two people");
  const [v1, v2] = d.votes;
  e.admin("setAttendance", { session: S(1), voteId: v1.id, attended: true });
  e.admin("setAttendance", { session: S(1), voteId: v2.id, attended: true });
  e.admin("setAttendance", { session: S(1), voteId: v2.id, attended: false });
  d = e.admin("list");
  assert.deepStrictEqual(d.checkins.map(c => c.email), [v1.email], "Absent only removes that person");
  assert.strictEqual(e.get({ track: "student" }).votes, undefined, "emails are not public");
  e.admin("editVote", { id: v1.id, user: v1.user, email: "fixed.mail@camtech.edu.kh", status: v1.status });
  assert.strictEqual(e.admin("list").checkins[0].email, "fixed.mail@camtech.edu.kh", "corrected email reaches attendance");
});

t("syncPortal: sends attendance to the e-book portal, organisers only", () => {
  const e = setupEnv(); e.env.ctx.setup();
  e.admin("saveSession", { title: "Sync Book", author: "A", date: today });
  e.vote({ session: S(1), user: "Sok Dara", email: "sok.dara", status: "I'll Attend" });
  e.admin("setAttendance", { session: S(1), voteId: e.admin("list").votes[0].id, attended: true });
  assert.strictEqual(e.post({ action: "syncPortal", track: "student", key: "bad" }).ok, false);
  e.env.fetches.length = 0;
  assert.match(e.admin("syncPortal").error, /E-book portal/, "a wrong answer is reported");
  const f = e.env.fetches[0], p = JSON.parse(f.opts.payload);
  assert.strictEqual(f.url, "https://camtech-ebook-portal.vercel.app/api/portal");
  assert.strictEqual(p.action, "bcPush"); assert.strictEqual(p.checkins[0].email, "sok.dara@camtech.edu.kh"); assert.ok(p.sessions[0].createdAt);
});

t("email login: only the four admins, checked by Google and on every request", () => {
  const props = { GOOGLE_CLIENT_ID: "cid" };
  const e = setupEnv(props); e.env.ctx.setup();
  let g = {};
  e.env.ctx.fakeFetch = url => url.includes("tokeninfo") ? { code: g.code || 200, body: Object.assign({ aud: "cid", iss: "https://accounts.google.com", exp: String(Date.now() / 1000 + 600), email_verified: "true" }, g) } : null;
  const login = (x, extra) => { g = x; return e.post(Object.assign({ action: "googleLogin", credential: "a.b.c" }, extra)); };
  const list = token => e.post({ action: "list", track: "student", token });
  assert.strictEqual(e.post({ action: "loginInfo" }).googleClientId, "cid");
  for (const u of ["camtech.library", "SP6026010074", "sopheaneary.neuy", "ac6026010022"]) {
    const r = login({ email: u + "@camtech.edu.kh" });
    assert.ok(r.ok, r.error); assert.strictEqual(list(r.token).ok, true);
  }
  assert.strictEqual(login({ email: "someone@camtech.edu.kh" }).code, "not_admin");
  const A = "sp6026010074@camtech.edu.kh";
  assert.strictEqual(login({ email: A, aud: "other" }).ok, false, "token for another app");
  assert.strictEqual(login({ email: A, iss: "evil" }).ok, false);
  assert.strictEqual(login({ email: A, exp: "1" }).ok, false);
  assert.strictEqual(login({ email: A, email_verified: "false" }).ok, false);
  assert.strictEqual(login({ email: A, code: 400 }).ok, false);
  assert.strictEqual(login({ email: A }, { credential: "junk" }).ok, false);
  const good = login({ email: A }).token, [m, x, sig] = good.split("|");
  assert.strictEqual(list("ac6026010022@camtech.edu.kh|" + x + "|" + sig).code, "unauthorized", "changed email");
  assert.strictEqual(list(m + "|" + (Number(x) + 1) + "|" + sig).code, "unauthorized", "changed end time");
  assert.strictEqual(list(m + "|1|" + e.env.ctx.loginSignature_(m, 1)).code, "unauthorized", "ended login");
  assert.strictEqual(list("x").code, "unauthorized");
  assert.ok(Number(login({ email: A }, { remember: true }).token.split("|")[1]) - Date.now() > 29 * 86400000);
  for (let i = 0; i < 31; i++) e.post({ action: "login", key: "bad" });
  assert.strictEqual(list(good).ok, true, "wrong passwords by others do not lock out email logins");
  e.env.props.ADMIN_EMAILS = "camtech.library@camtech.edu.kh";
  assert.strictEqual(list(good).code, "unauthorized", "removed admin is out at once");
  assert.strictEqual(setupEnv().post({ action: "googleLogin", credential: "a.b.c" }).ok, false, "not set up");
});

t("sending points does not hold the lock, and carries the time of the list", () => {
  const e = setupEnv(); e.env.ctx.setup();
  e.admin("saveSession", { title: "B", author: "A", date: today });
  let held = 0, during = null;
  e.env.ctx.LockService.getScriptLock = () => ({ tryLock: () => { held++; return true; }, releaseLock: () => { held--; } });
  e.env.ctx.fakeFetch = () => { during = held; return { code: 200, body: { ok: true, points: 20, matched: 0, removed: 0, status: {} } }; };
  assert.strictEqual(e.admin("syncPortal").ok, true); assert.strictEqual(during, 0); assert.strictEqual(held, 0);
  assert.ok(Math.abs(JSON.parse(e.env.fetches.pop().opts.payload).at - Date.now()) < 5000);
});

t("a flood of replies is stopped", () => {
  const e = setupEnv(); e.env.ctx.setup(); e.admin("saveSession", { title: "B", author: "A", date: today });
  let last; for (let i = 0; i < 130; i++) last = e.vote({ session: S(1), user: "Bot", status: "I'll Attend" });
  assert.match(last.error, /Too many replies/); assert.strictEqual(e.admin("list").ok, true);
});

console.log(`\n${passed} backend tests passed`);
