/**
 * CamTech Book Club - attendance backend (Google Apps Script)
 * Version 6: admins log in with their school email (Google). Attendance is sent to the e-book portal for points
 *
 * Sheets (created automatically; new columns are added to old sheets automatically):
 *   Sessions  - one row per reading session
 *   Votes     - RSVP: one row per person per session (a new answer replaces the old one)
 *   Feedback  - rating and comment: one row per person per session
 *   Checkins  - who actually came: one row per person per session
 *   Archive   - anything deleted is copied here first and can be restored from the dashboard
 *
 * Script Properties (Project Settings > Script Properties):
 *   ADMIN_KEY               required. Backup password for the dashboard, and the key shared with the e-book portal.
 *   GOOGLE_CLIENT_ID        for email login. The same Google Client ID the e-book portal uses.
 *   ADMIN_EMAILS            optional. Comma-separated list that replaces ADMIN_EMAILS_DEFAULT below.
 *   PORTAL_URL              optional. The e-book portal, if it moves. Its BOOKCLUB_KEY (Vercel) must equal ADMIN_KEY.
 *   SITE_URL                optional. e.g. https://camtech-bookclub.vercel.app/  (used in Telegram messages)
 *   TELEGRAM_BOT_TOKEN      optional. Announcements, reminders, and checking Telegram users.
 *   TELEGRAM_CHAT_STUDENT   optional. Chat ID for student messages.
 *   TELEGRAM_CHAT_STAFF     optional. Chat ID for staff messages.
 *
 * Every request is a POST with a JSON body sent as text/plain. GET only returns public session details.
 */

const TZ = 'Asia/Phnom_Penh';
const PORTAL_DEFAULT = 'https://camtech-ebook-portal.vercel.app';
const EMAIL_DOMAIN = 'camtech.edu.kh';

// Who can open the dashboard. Add or remove an email here, then deploy a new version.
const ADMIN_EMAILS_DEFAULT = [
  'camtech.library@camtech.edu.kh',
  'sp6026010074@camtech.edu.kh',
  'sopheaneary.neuy@camtech.edu.kh',
  'ac6026010022@camtech.edu.kh'
];
const LOGIN_HOURS = 12;             // normal login
const LOGIN_HOURS_REMEMBER = 720;   // "Remember on this device": 30 days

const TRACKS = {
  student: { prefix: 'Student', label: 'Student Reading' },
  staff:   { prefix: 'Staff',   label: 'Staff Reading' }
};

const STATUSES = ["I'll Attend", "Can't Attend", 'Not Sure Yet'];
const RATINGS = ['1', '2', '3', '4', '5'];

// New columns are only ever added at the END, so sheets made by version 2 keep working.
const SHEETS = {
  Sessions: ['track', 'number', 'session', 'title', 'author', 'chapter', 'pages', 'date', 'time', 'location', 'createdAt', 'updatedAt'],
  Votes:    ['id', 'createdAt', 'updatedAt', 'track', 'session', 'user', 'userKey', 'telegramId', 'status', 'reason', 'comment', 'memberId', 'email'],
  Feedback: ['id', 'createdAt', 'updatedAt', 'track', 'session', 'user', 'userKey', 'telegramId', 'rating', 'comment', 'memberId'],
  Checkins: ['id', 'createdAt', 'track', 'session', 'user', 'userKey', 'memberId', 'telegramId', 'method', 'email'],
  Archive:  ['archivedAt', 'reason', 'sheet', 'data', 'id', 'batch', 'restoredAt']
};

const LIMITS = { user: 80, memberId: 30, reason: 300, comment: 500, title: 200, author: 120, chapter: 80, pages: 40, time: 60, location: 120 };

const MAX_FAILED_LOGINS = 30;       // per 10 minutes, across everyone
const MAX_PUBLIC_PER_MINUTE = 120;
const TELEGRAM_MAX_AGE_SEC = 86400;

/* ------------------------------------------------------------------ */
/* Entry points                                                        */
/* ------------------------------------------------------------------ */

function doGet(e) {
  const p = (e && e.parameter) || {};
  return respond_(() => {
    if (p.action === 'health') return { ok: true, version: 6 };
    return getPublic_({ track: p.track });
  });
}

function doPost(e) {
  return respond_(() => {
    let body;
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (err) {
      throw new UserError_('Request was not valid JSON.');
    }
    return route_(body);
  });
}

function route_(body) {
  const action = String(body.action || '');
  switch (action) {
    // Public
    case 'getPublic':     return getPublic_(body);
    case 'vote':          limitPublic_(); return withLock_(() => submitVote_(body));
    case 'feedback':      limitPublic_(); return withLock_(() => submitFeedback_(body));
    case 'checkIn':       return withLock_(() => selfCheckIn_(body));
    case 'loginInfo':     return { ok: true, googleClientId: prop_('GOOGLE_CLIENT_ID').trim() };
    case 'googleLogin':   return googleLogin_(body);
    // Organisers only
    case 'login':         requireAdmin_(body); return { ok: true };
    case 'list':          requireAdmin_(body); return listTrack_(body);
    case 'saveSession':   requireAdmin_(body); return withLock_(() => saveSession_(body));
    case 'deleteSession': requireAdmin_(body); return withLock_(() => deleteSession_(body));
    case 'editVote':      requireAdmin_(body); return withLock_(() => editVote_(body));
    case 'deleteVote':    requireAdmin_(body); return withLock_(() => deleteVote_(body));
    case 'setAttendance': requireAdmin_(body); return withLock_(() => setAttendance_(body));
    case 'syncPortal':    requireAdmin_(body); return syncPortal_(body);
    case 'clearTrack':    requireAdmin_(body); return withLock_(() => clearTrack_(body));
    case 'listArchive':   requireAdmin_(body); return listArchive_(body);
    case 'restoreBatch':  requireAdmin_(body); return withLock_(() => restoreBatch_(body));
    default: throw new UserError_('Unknown action: ' + action);
  }
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

/** Stops a flood of fake replies: at most MAX_PUBLIC_PER_MINUTE from everyone together. */
function limitPublic_() {
  const cache = CacheService.getScriptCache(), key = 'public:' + Math.floor(Date.now() / 60000);
  const n = Number(cache.get(key) || 0);
  if (n >= MAX_PUBLIC_PER_MINUTE) throw new UserError_('Too many replies right now. Please try again in a minute.');
  cache.put(key, String(n + 1), 120);
}

function getPublic_(body) {
  const track = requireTrack_(body.track);
  const today = today_();
  const sessions = readSessions_(track).map(publicSession_);
  return {
    ok: true,
    track: track,
    today: today,
    sessions: sessions,
    activeSession: activeSessionKey_(sessions, today)
  };
}

/** "Current" = the next session that has not happened yet; if none, the latest one. */
function activeSessionKey_(sessions, today) {
  if (!sessions.length) return '';
  const upcoming = sessions.filter(s => !s.date || s.date >= today)
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.number - b.number);
  return (upcoming[0] || sessions[0]).session;
}

function isOpenForVotes_(s, today) { return !s.date || s.date >= today; }
function isOpenForFeedback_(s, today) { return Boolean(s.date) && s.date <= today; }

function identity_(body) {
  const tgUser = telegramUser_(body.tgInitData);
  const user = clean_(body.user, LIMITS.user);
  if (!user) throw new UserError_('Please enter your full name.');
  const memberId = cleanId_(body.memberId);
  const email = cleanEmail_(body.email);
  const telegramId = tgUser ? String(tgUser.id) : '';
  const userKey = telegramId ? 'tg:' + telegramId : email ? 'email:' + email : memberId ? 'id:' + memberId : 'name:' + nameKey_(user);
  return { user: user, memberId: memberId, email: email, telegramId: telegramId, userKey: userKey, verified: Boolean(tgUser) };
}

function submitVote_(body) {
  const track = requireTrack_(body.track);
  const s = requireSessionRow_(track, body.session);
  if (!isOpenForVotes_(s, today_())) throw new UserError_('This session has already happened. Please choose an upcoming session.');
  const status = String(body.status || '');
  if (STATUSES.indexOf(status) < 0) throw new UserError_('Unknown answer.');
  const who = identity_(body);
  const reason = status === "Can't Attend" ? clean_(body.reason, LIMITS.reason) : '';
  if (status === "Can't Attend" && !reason) throw new UserError_('Please give a reason for missing the session.');
  const comment = clean_(body.comment, LIMITS.comment);
  const now = nowIso_();

  const votes = table_('Votes');
  const existing = findPerson_(votes.rows, track, s.session, who);
  if (existing) {
    votes.update(existing, { updatedAt: now, user: who.user, status: status, reason: reason,
                             comment: comment || existing.comment, memberId: who.memberId || existing.memberId,
                             email: who.email || existing.email });
  } else {
    votes.append({ id: newId_(), createdAt: now, updatedAt: now, track: track, session: s.session, user: who.user,
                   userKey: who.userKey, telegramId: who.telegramId, status: status, reason: reason, comment: comment,
                   memberId: who.memberId, email: who.email });
  }
  return { ok: true, updated: Boolean(existing), verifiedTelegram: who.verified };
}

function submitFeedback_(body) {
  const track = requireTrack_(body.track);
  const s = requireSessionRow_(track, body.session);
  if (!isOpenForFeedback_(s, today_())) throw new UserError_('You can rate a session on its day or after it.');
  const rating = String(body.rating || '').replace(/[^0-9]/g, '');
  if (RATINGS.indexOf(rating) < 0) throw new UserError_('Please choose a rating from 1 to 5.');
  const who = identity_(body);
  const comment = clean_(body.comment, LIMITS.comment);
  const now = nowIso_();

  const fb = table_('Feedback');
  const old = findPerson_(fb.rows, track, s.session, who);
  if (old) fb.update(old, { updatedAt: now, user: who.user, rating: rating, comment: comment || old.comment,
                            memberId: who.memberId || old.memberId });
  else fb.append({ id: newId_(), createdAt: now, updatedAt: now, track: track, session: s.session, user: who.user,
                   userKey: who.userKey, telegramId: who.telegramId, rating: rating, comment: comment, memberId: who.memberId });
  return { ok: true, updated: Boolean(old) };
}

function selfCheckIn_(body) {
  const track = requireTrack_(body.track);
  const s = requireSessionRow_(track, body.session);
  if (s.date && s.date !== today_()) throw new UserError_('Check-in is only open on the day of the session (' + s.date + ').');
  if (String(body.code || '').replace(/\s/g, '') !== checkinCode_(s.session)) throw new UserError_('The check-in code is not correct. Ask the organiser for today\'s code.');
  const who = identity_(body);
  const ci = table_('Checkins');
  const old = findPerson_(ci.rows, track, s.session, who);
  if (old) return { ok: true, already: true };
  ci.append({ id: newId_(), createdAt: nowIso_(), track: track, session: s.session, user: who.user, userKey: who.userKey,
              memberId: who.memberId, telegramId: who.telegramId, method: 'self', email: who.email });
  return { ok: true, already: false };
}

/** Same person = same Telegram account, school email or member ID, or (if none) same name. */
function findPerson_(rows, track, session, who) {
  return rows.find(r => r.track === track && r.session === session && r.userKey === who.userKey) ||
    (who.email ? rows.find(r => r.track === track && r.session === session && r.email === who.email) : null) ||
    (!who.telegramId && !who.memberId && !who.email
      ? null
      : rows.find(r => r.track === track && r.session === session && r.userKey === 'name:' + nameKey_(who.user) &&
                       (!r.email || !who.email || r.email === who.email)));
}

/* ------------------------------------------------------------------ */
/* Organisers                                                          */
/* ------------------------------------------------------------------ */

function listTrack_(body) {
  const track = requireTrack_(body.track);
  const today = today_();
  const sessions = readSessions_(track).map(r => Object.assign(publicSession_(r), { createdAt: r.createdAt, checkinCode: checkinCode_(r.session) }));
  const person = r => ({ user: r.user, userKey: r.userKey, nameKey: nameKey_(r.user), memberId: r.memberId || '', email: r.email || '' });
  const votes = table_('Votes').rows.filter(r => r.track === track).map(r => Object.assign(person(r), {
    id: r.id, createdAt: r.createdAt, updatedAt: r.updatedAt, session: r.session,
    telegram: Boolean(r.telegramId), status: r.status, reason: r.reason, comment: r.comment
  }));
  const feedback = table_('Feedback').rows.filter(r => r.track === track).map(r => Object.assign(person(r), {
    id: r.id, session: r.session, rating: Number(r.rating) || 0, comment: r.comment || '', updatedAt: r.updatedAt
  }));
  const checkins = table_('Checkins').rows.filter(r => r.track === track).map(r => Object.assign(person(r), {
    id: r.id, session: r.session, method: r.method, createdAt: r.createdAt
  }));
  return { ok: true, track: track, today: today, sessions: sessions, activeSession: activeSessionKey_(sessions, today),
           votes: votes, feedback: feedback, checkins: checkins };
}

function saveSession_(body) {
  const track = requireTrack_(body.track);
  const fields = {
    title: clean_(body.title, LIMITS.title),
    author: clean_(body.author, LIMITS.author).replace(/^by\s+/i, ''),
    chapter: clean_(body.chapter, LIMITS.chapter),
    pages: clean_(body.pages, LIMITS.pages),
    date: String(body.date || '').trim(),
    time: clean_(body.time, LIMITS.time),
    location: clean_(body.location, LIMITS.location)
  };
  if (!fields.title) throw new UserError_('Book title is required.');
  if (!fields.author) throw new UserError_('Author is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) throw new UserError_('Session date is required (YYYY-MM-DD).');

  const sessions = table_('Sessions');
  const now = nowIso_();
  let row = null;
  let created = false;

  if (body.session) {
    row = sessions.rows.find(r => r.track === track && r.session === String(body.session));
    if (!row) throw new UserError_('That session no longer exists. Refresh the page.');
    sessions.update(row, Object.assign({ updatedAt: now }, fields));
  } else {
    const used = sessions.rows.filter(r => r.track === track).map(r => Number(r.number) || 0);
    let number = Number(body.number) || 0;
    if (!number) number = (used.length ? Math.max.apply(null, used) : 0) + 1;
    if (used.indexOf(number) >= 0) throw new UserError_('Session ' + number + ' already exists.');
    const key = TRACKS[track].prefix + ' - Session ' + number;
    row = Object.assign({ track: track, number: number, session: key, createdAt: now, updatedAt: now }, fields);
    sessions.append(row);
    created = true;
  }

  let telegram = null;
  if (created && body.broadcast) telegram = sendTelegram_(track, announceText_(track, row, siteUrl_(body.voteUrl), 'new'));
  return { ok: true, created: created, session: row.session, telegram: telegram };
}

function deleteSession_(body) {
  const track = requireTrack_(body.track);
  const key = String(body.session || '');
  const sessions = table_('Sessions');
  const row = sessions.rows.find(r => r.track === track && r.session === key);
  if (!row) throw new UserError_('Session not found.');
  const batch = newId_();
  const reason = 'Deleted ' + key;
  const out = {};
  ['Votes', 'Feedback', 'Checkins'].forEach(name => {
    const t = table_(name);
    const rows = t.rows.filter(r => r.track === track && r.session === key);
    archive_(batch, reason, name, rows);
    t.removeMany(rows);
    out[name] = rows.length;
  });
  archive_(batch, reason, 'Sessions', [row]);
  sessions.removeMany([row]);
  return { ok: true, removedVotes: out.Votes, removedFeedback: out.Feedback, removedCheckins: out.Checkins, batch: batch };
}

function editVote_(body) {
  const votes = table_('Votes');
  const row = votes.rows.find(r => r.id === String(body.id || ''));
  if (!row) throw new UserError_('This record was changed or deleted. Refresh and try again.');
  const status = String(body.status || row.status);
  if (STATUSES.indexOf(status) < 0) throw new UserError_('Unknown answer.');
  const user = clean_(body.user != null ? body.user : row.user, LIMITS.user);
  if (!user) throw new UserError_('Name cannot be empty.');
  const memberId = body.memberId != null ? cleanId_(body.memberId) : row.memberId;
  const session = body.session ? requireSessionRow_(row.track, body.session).session : row.session;
  const email = body.email != null ? cleanEmail_(body.email) : row.email;
  const userKey = row.telegramId ? row.userKey : email ? 'email:' + email : memberId ? 'id:' + memberId : 'name:' + nameKey_(user);

  const clash = votes.rows.find(r => r !== row && r.track === row.track && r.session === session && r.userKey === userKey);
  if (clash) throw new UserError_(user + ' already has an answer for that session. Delete one of them first.');

  // Someone already confirmed as Attended: keep that record on the same person, so a corrected email also reaches the portal.
  const ci = table_('Checkins');
  ci.rows.filter(r => r.track === row.track && r.session === row.session && samePerson_(r, row))
    .forEach(r => ci.update(r, { user: user, userKey: userKey, memberId: memberId, email: email, session: session }));
  votes.update(row, {
    updatedAt: nowIso_(), user: user, userKey: userKey, memberId: memberId, email: email, session: session, status: status,
    reason: status === "Can't Attend" ? clean_(body.reason, LIMITS.reason) : '',
    comment: clean_(body.comment, LIMITS.comment)
  });
  return { ok: true };
}

function deleteVote_(body) {
  const votes = table_('Votes');
  const row = votes.rows.find(r => r.id === String(body.id || ''));
  if (!row) throw new UserError_('This record was already deleted. Refresh the page.');
  archive_(newId_(), 'Deleted reply from ' + row.user + ' (' + row.session + ')', 'Votes', [row]);
  votes.removeMany([row]);
  return { ok: true };
}

/** Organiser marks someone as came / did not come. Works for RSVP people and walk-ins. */
function setAttendance_(body) {
  const track = requireTrack_(body.track);
  const s = requireSessionRow_(track, body.session);
  const ci = table_('Checkins');
  let who;
  if (body.voteId) {
    const v = table_('Votes').rows.find(r => r.id === String(body.voteId));
    if (!v) throw new UserError_('That reply no longer exists. Refresh the page.');
    who = { user: v.user, userKey: v.userKey, memberId: v.memberId || '', email: v.email || '', telegramId: v.telegramId || '' };
  } else {
    const user = clean_(body.user, LIMITS.user);
    if (!user) throw new UserError_('Name is required.');
    const memberId = cleanId_(body.memberId);
    const email = cleanEmail_(body.email);
    who = { user: user, memberId: memberId, email: email, telegramId: '', userKey: email ? 'email:' + email : memberId ? 'id:' + memberId : 'name:' + nameKey_(user) };
  }
  const existing = ci.rows.filter(r => r.track === track && r.session === s.session && samePerson_(r, who));
  if (body.attended) {
    if (!existing.length) ci.append({ id: newId_(), createdAt: nowIso_(), track: track, session: s.session, user: who.user,
                                      userKey: who.userKey, memberId: who.memberId, telegramId: who.telegramId, method: 'organiser', email: who.email });
  } else if (existing.length) {
    archive_(newId_(), 'Unmarked attendance for ' + who.user + ' (' + s.session + ')', 'Checkins', existing);
    ci.removeMany(existing);
  }
  return { ok: true };
}

/** Same Telegram / email / ID key; if both have an email, the emails decide; otherwise a record saved by name only. */
function samePerson_(a, b) {
  if (a.userKey === b.userKey) return true;
  if (a.email && b.email) return a.email === b.email;
  return a.userKey === 'name:' + nameKey_(b.user) || b.userKey === 'name:' + nameKey_(a.user);
}

/** Sends who attended to the e-book portal, which gives (or takes back) the Book Club points. */
function syncPortal_(body) {
  // The list is read under the lock; sending is outside it, so replies are never kept waiting for the portal.
  const snap = withLock_(() => ({ at: Date.now(), data: listTrack_(body) })), data = snap.data;
  const base = (prop_('PORTAL_URL') || PORTAL_DEFAULT).replace(/\/+$/, '');
  let code = 0, out = null;
  try {
    const res = UrlFetchApp.fetch(base + '/api/portal', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({
        action: 'bcPush', key: prop_('ADMIN_KEY'), track: data.track, at: snap.at,
        sessions: data.sessions.map(s => ({ session: s.session, title: s.title, date: s.date, createdAt: s.createdAt })),
        checkins: data.checkins.map(c => ({ id: c.id, session: c.session, user: c.user, memberId: c.memberId, email: c.email }))
      })
    });
    code = res.getResponseCode();
    out = JSON.parse(res.getContentText());
  } catch (err) { console.error(err && err.stack || err); }
  if (code !== 200 || !out || !out.ok) throw new UserError_('E-book portal: ' + ((out && out.error) || 'no answer' + (code ? ' (' + code + ')' : '')), 'portal');
  return { ok: true, points: out.points, added: out.matched, removed: out.removed, status: out.status || {} };
}

function clearTrack_(body) {
  const track = requireTrack_(body.track);
  if (String(body.confirm || '') !== 'CLEAR ' + track.toUpperCase()) throw new UserError_('Confirmation text did not match.');
  const batch = newId_();
  const reason = 'Cleared all ' + TRACKS[track].label + ' history';
  const out = {};
  ['Votes', 'Feedback', 'Checkins', 'Sessions'].forEach(name => {
    const t = table_(name);
    const rows = t.rows.filter(r => r.track === track);
    archive_(batch, reason, name, rows);
    t.removeMany(rows);
    out[name] = rows.length;
  });
  return { ok: true, removed: out, batch: batch };
}

/* ------------------------------------------------------------------ */
/* Archive / restore                                                   */
/* ------------------------------------------------------------------ */

function archive_(batch, reason, sheetName, rows) {
  if (!rows.length) return;
  const sh = sheet_('Archive');
  const now = nowIso_();
  const lines = rows.map(r => {
    const copy = Object.assign({}, r);
    delete copy._row;
    return [now, reason, sheetName, JSON.stringify(copy), newId_(), batch, ''];
  });
  sh.getRange(sh.getLastRow() + 1, 1, lines.length, SHEETS.Archive.length).setNumberFormat('@').setValues(lines);
}

function listArchive_(body) {
  const track = requireTrack_(body.track);
  const groups = {};
  table_('Archive').rows.forEach(r => {
    let data;
    try { data = JSON.parse(r.data); } catch (e) { return; }
    if (data.track !== track) return;
    const key = r.batch || r.id || r.archivedAt;
    const g = groups[key] || (groups[key] = { batch: key, archivedAt: r.archivedAt, reason: r.reason, counts: {}, restoredAt: r.restoredAt || '' });
    g.counts[r.sheet] = (g.counts[r.sheet] || 0) + 1;
    if (!r.restoredAt) g.restoredAt = '';
  });
  const batches = Object.keys(groups).map(k => groups[k])
    .sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt))).slice(0, 100);
  return { ok: true, batches: batches };
}

function restoreBatch_(body) {
  const batch = String(body.batch || '');
  const arch = table_('Archive');
  const items = arch.rows.filter(r => (r.batch || r.id || r.archivedAt) === batch && !r.restoredAt);
  if (!items.length) throw new UserError_('Nothing to restore. It may already be restored.');
  const order = ['Sessions', 'Votes', 'Feedback', 'Checkins'];
  items.sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet));
  const now = nowIso_();
  const out = { restored: 0, skipped: 0 };
  const tables = {};
  items.forEach(item => {
    const t = tables[item.sheet] || (tables[item.sheet] = table_(item.sheet));
    const data = JSON.parse(item.data);
    let clash;
    if (item.sheet === 'Sessions') clash = t.rows.find(r => r.track === data.track && r.session === data.session);
    else if (item.sheet === 'Votes' || item.sheet === 'Feedback' || item.sheet === 'Checkins') {
      const sessionExists = (tables.Sessions || (tables.Sessions = table_('Sessions'))).rows
        .some(r => r.track === data.track && r.session === data.session);
      clash = !sessionExists || t.rows.find(r => r.id === data.id ||
        (r.track === data.track && r.session === data.session && r.userKey === data.userKey));
    }
    if (clash) { out.skipped++; }
    else { t.append(data); out.restored++; }
    arch.update(item, { restoredAt: now });
  });
  return Object.assign({ ok: true }, out);
}

/* ------------------------------------------------------------------ */
/* Telegram                                                            */
/* ------------------------------------------------------------------ */

function telegramUser_(initData) {
  if (!initData) return null;
  const token = prop_('TELEGRAM_BOT_TOKEN');
  if (!token) return null;
  return verifyTelegramInitData_(String(initData), token, Math.floor(Date.now() / 1000));
}

/** Checks Telegram Web App initData. Returns the user object or null. */
function verifyTelegramInitData_(initData, botToken, nowSec) {
  const pairs = {};
  initData.split('&').forEach(part => {
    if (!part) return;
    const i = part.indexOf('=');
    const k = decodeURIComponent(i < 0 ? part : part.slice(0, i));
    const v = i < 0 ? '' : decodeURIComponent(part.slice(i + 1).replace(/\+/g, '%20'));
    pairs[k] = v;
  });
  const hash = pairs.hash;
  if (!hash) return null;
  const check = Object.keys(pairs).filter(k => k !== 'hash').sort().map(k => k + '=' + pairs[k]).join('\n');
  const secret = Utilities.computeHmacSha256Signature(toBytes_(botToken), toBytes_('WebAppData'));
  const sig = Utilities.computeHmacSha256Signature(toBytes_(check), secret);
  if (toHex_(sig) !== String(hash).toLowerCase()) return null;
  const authDate = Number(pairs.auth_date) || 0;
  if (!authDate || nowSec - authDate > TELEGRAM_MAX_AGE_SEC) return null;
  try {
    const user = JSON.parse(pairs.user || 'null');
    return user && user.id ? user : null;
  } catch (e) {
    return null;
  }
}

function siteUrl_(fallback) {
  const u = prop_('SITE_URL') || String(fallback || '');
  if (!/^https:\/\//.test(u)) return '';
  return u.split(/[?#]/)[0].replace(/[^/]*$/, '');
}

function announceText_(track, row, base, kind) {
  const label = TRACKS[track].label;
  const head = {
    'new': '📚 ' + label + ' - Session ' + row.number,
    'tomorrow': '⏰ Reminder: ' + label + ' Session ' + row.number + ' is tomorrow',
    'feedback': '⭐ Thank you for joining ' + label + ' Session ' + row.number
  }[kind];
  const lines = [head, '', 'Book: ' + row.title + ' by ' + row.author];
  if (kind !== 'feedback') {
    if (row.chapter || row.pages) lines.push('Reading: ' + [row.chapter, row.pages ? 'p. ' + row.pages : ''].filter(String).join(', '));
    lines.push('Date: ' + row.date + (row.time ? ', ' + row.time : ''));
    if (row.location) lines.push('Place: ' + row.location);
    if (base) lines.push('', 'Please reply here: ' + base + '?track=' + track);
  } else if (base) {
    lines.push('', 'How was it? Rate the session: ' + base + 'feedback.html?track=' + track);
  }
  return lines.join('\n');
}

function sendTelegram_(track, text) {
  const token = prop_('TELEGRAM_BOT_TOKEN');
  const chat = prop_('TELEGRAM_CHAT_' + track.toUpperCase());
  if (!token || !chat) return { sent: false, note: 'Telegram not set up for this track.' };
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chat, text: text, disable_web_page_preview: true }),
    muteHttpExceptions: true
  });
  const okSend = res.getResponseCode() === 200;
  return { sent: okSend, note: okSend ? 'Telegram message sent.' : 'Telegram error ' + res.getResponseCode() };
}

/** Runs every morning (see installReminderTrigger): reminder for sessions tomorrow. */
function sendReminders() {
  const today = today_();
  const tomorrow = shiftDate_(today, 1);
  const yesterday = shiftDate_(today, -1);
  const base = siteUrl_('');
  const log = [];
  Object.keys(TRACKS).forEach(track => {
    readSessions_(track).forEach(s => {
      if (s.date === tomorrow) log.push(track + ' tomorrow: ' + JSON.stringify(sendTelegram_(track, announceText_(track, s, base, 'tomorrow'))));
    });
  });
  console.log(log.join('\n') || 'No sessions yesterday or tomorrow.');
  return log;
}

/** Run once from the editor to turn on daily 8 AM reminders (Cambodia time). */
function installReminderTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'sendReminders')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendReminders').timeBased().everyDays(1).atHour(8).inTimezone(TZ).create();
  console.log('Daily reminders are on (8 AM Cambodia time).');
}

/* ------------------------------------------------------------------ */
/* Auth and check-in code                                              */
/* ------------------------------------------------------------------ */

function adminEmails_() {
  const list = prop_('ADMIN_EMAILS');
  return (list ? list.split(',') : ADMIN_EMAILS_DEFAULT).map(e => e.trim().toLowerCase()).filter(Boolean);
}

/** Login with Google: Google confirms the email, then the email must be on the admin list. */
function googleLogin_(body) {
  const clientId = prop_('GOOGLE_CLIENT_ID').trim();
  if (!clientId) throw new UserError_('Email login is not set up yet (GOOGLE_CLIENT_ID in Script Properties).');
  if (!prop_('ADMIN_KEY')) throw new UserError_('ADMIN_KEY is not set in Script Properties.');
  const credential = String(body.credential || '');
  const failed = () => new UserError_('Google sign-in failed. Please try again.', 'unauthorized');
  if (credential.length > 4000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) throw failed();
  let t = null;
  try {
    const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) t = JSON.parse(res.getContentText());
  } catch (err) { console.error(err && err.stack || err); }
  if (!t || !t.email || t.aud !== clientId || ['accounts.google.com', 'https://accounts.google.com'].indexOf(t.iss) < 0 ||
      !(Number(t.exp) * 1000 > Date.now()) || String(t.email_verified) !== 'true') throw failed();
  const email = String(t.email).toLowerCase();
  if (adminEmails_().indexOf(email) < 0) throw new UserError_(email + ' is not an admin of the Book Club.', 'not_admin');
  const until = Date.now() + (body.remember ? LOGIN_HOURS_REMEMBER : LOGIN_HOURS) * 3600000;
  return { ok: true, email: email, token: email + '|' + until + '|' + loginSignature_(email, until) };
}

function loginSignature_(email, until) {
  return toHex_(Utilities.computeHmacSha256Signature(toBytes_('login:' + email + '|' + until), toBytes_(prop_('ADMIN_KEY'))));
}

/** The login is checked again on every request, so removing an email from the list takes effect at once. */
function checkLoginToken_(token) {
  const p = String(token).split('|');
  const ok = p.length === 3 && safeEqual_(p[2], loginSignature_(p[0], p[1])) && Number(p[1]) > Date.now();
  if (!ok) throw new UserError_('Your login has ended. Please log in again.', 'unauthorized');
  if (adminEmails_().indexOf(p[0]) < 0) throw new UserError_(p[0] + ' is not an admin of the Book Club.', 'unauthorized');
}

function requireAdmin_(body) {
  const expected = prop_('ADMIN_KEY');
  if (!expected) throw new UserError_('ADMIN_KEY is not set in Script Properties.');
  if (body.token) return checkLoginToken_(body.token);
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('failedLogins') || 0);
  if (fails >= MAX_FAILED_LOGINS) throw new UserError_('Too many wrong passwords. Wait 10 minutes.', 'locked');
  if (!safeEqual_(String(body.key || ''), expected)) {
    cache.put('failedLogins', String(fails + 1), 600);
    Utilities.sleep(800); // slows down guessing
    throw new UserError_('Wrong organiser password.', 'unauthorized');
  }
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 6-digit code per session, derived from ADMIN_KEY, so only organisers can show it. */
function checkinCode_(sessionKey) {
  const sig = Utilities.computeHmacSha256Signature(toBytes_('checkin:' + sessionKey), toBytes_(prop_('ADMIN_KEY') || 'unset'));
  let n = 0;
  for (let i = 0; i < 4; i++) n = n * 256 + ((sig[i] + 256) % 256);
  return String(n % 1000000).padStart(6, '0');
}

/* ------------------------------------------------------------------ */
/* Sheet helpers                                                       */
/* ------------------------------------------------------------------ */

function spreadsheet_() {
  const id = prop_('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

const sheetCache_ = {};
function sheet_(name) {
  if (sheetCache_[name]) return sheetCache_[name];
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(name);
  const headers = SHEETS[name];
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  } else {
    // Add any new columns (from a newer version) to an older sheet.
    const have = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    if (have.some((h, i) => String(h) !== headers[i])) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    }
  }
  sheetCache_[name] = sh;
  return sh;
}

/** Loads a whole sheet as objects. Rows keep their sheet row number for updates. */
function table_(name) {
  const sh = sheet_(name);
  const headers = SHEETS[name];
  const last = sh.getLastRow();
  const values = last > 1 ? sh.getRange(2, 1, last - 1, headers.length).getValues() : [];
  const rows = values.map((vals, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => { o[h] = vals[j] instanceof Date ? vals[j].toISOString() : String(vals[j]); });
    return o;
  }).filter(o => o[headers[0]] !== '');

  return {
    rows: rows,
    append(obj) {
      const line = headers.map(h => obj[h] == null ? '' : String(obj[h]));
      sh.getRange(sh.getLastRow() + 1, 1, 1, headers.length).setNumberFormat('@').setValues([line]);
      obj._row = sh.getLastRow();
      rows.push(obj);
    },
    update(row, changes) {
      Object.assign(row, changes);
      const line = headers.map(h => row[h] == null ? '' : String(row[h]));
      sh.getRange(row._row, 1, 1, headers.length).setValues([line]);
    },
    removeMany(list) {
      list.map(r => r._row).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
      const gone = new Set(list);
      for (let i = rows.length - 1; i >= 0; i--) if (gone.has(rows[i])) rows.splice(i, 1);
      // Row numbers below a deleted row moved up; fix the cached numbers.
      const deleted = list.map(r => r._row).sort((a, b) => a - b);
      rows.forEach(r => { r._row -= deleted.filter(n => n < r._row).length; });
    }
  };
}

function readSessions_(track) {
  return table_('Sessions').rows
    .filter(r => r.track === track)
    .sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0));
}

function publicSession_(r) {
  return { session: r.session, number: Number(r.number) || 0, title: r.title, author: r.author,
           chapter: r.chapter, pages: r.pages, date: r.date, time: r.time, location: r.location };
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function UserError_(message, code) {
  this.message = message;
  this.code = code || 'bad_request';
}

function respond_(fn) {
  let out;
  try {
    out = fn();
  } catch (err) {
    if (err instanceof UserError_) out = { ok: false, error: err.message, code: err.code };
    else {
      console.error(err && err.stack || err);
      out = { ok: false, error: 'Server error. Please try again.', code: 'server_error' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new UserError_('The server is busy. Please try again.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function requireTrack_(t) {
  const track = String(t || '').toLowerCase();
  if (!TRACKS[track]) throw new UserError_('Unknown track. Use "student" or "staff".');
  return track;
}

function requireSessionRow_(track, key) {
  const k = String(key || '');
  const found = table_('Sessions').rows.find(r => r.track === track && r.session === k);
  if (!found) throw new UserError_('That session does not exist. Please refresh the page.');
  return found;
}

function clean_(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanId_(v) {
  return clean_(v, LIMITS.memberId).toUpperCase().replace(/[^\p{L}\p{N}-]/gu, '');
}

/** School email. "sok.dara" becomes sok.dara@camtech.edu.kh. Empty is allowed (old records). */
function cleanEmail_(v) {
  let e = clean_(v, 100).toLowerCase();
  if (!e) return '';
  if (e.indexOf('@') < 0) e += '@' + EMAIL_DOMAIN;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(e) || e.split('@')[1] !== EMAIL_DOMAIN) throw new UserError_('Please use your school email (@' + EMAIL_DOMAIN + ').');
  return e;
}

function nameKey_(name) {
  return String(name).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function shiftDate_(iso, days) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function newId_() { return Utilities.getUuid(); }
function nowIso_() { return new Date().toISOString(); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function toBytes_(s) { return Utilities.newBlob(String(s)).getBytes(); }
function toHex_(bytes) {
  return bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

/* ------------------------------------------------------------------ */
/* One-time tools (run from the Apps Script editor)                    */
/* ------------------------------------------------------------------ */

/** Creates the sheets and adds new columns to old ones. Safe to run more than once. */
function setup() {
  Object.keys(SHEETS).forEach(sheet_);
  if (!prop_('ADMIN_KEY')) console.warn('Remember to add ADMIN_KEY in Project Settings > Script Properties.');
  console.log('Sheets ready: ' + Object.keys(SHEETS).join(', '));
}

/* ------------------------------------------------------------------ */
/* ONE-TIME: bring in Session 1 attendance from the OLD Book Club sheet */
/* ------------------------------------------------------------------ */
/**
 * 1. Fill in MIG below.
 * 2. Run previewMigration -> read the log. Nothing is changed.
 * 3. Run runMigration once.
 * It creates "<Track> - Session 1" with the old book title and date, and marks everyone who answered
 * "I'll Attend" in the old sheet as came (Checkins). Only attendance is copied: no bot, no other old data.
 * If this system already has sessions, they move up by one (Session 1 -> 2, ...) with their data,
 * so the old one is Session 1 and new sessions continue from Session 2. Anything changed is copied to Archive first.
 * After it has run, this block can be deleted.
 */
const MIG = {
  OLD_SPREADSHEET_ID: '',          // the old Book Club Google Sheet: the long ID in its link (…/spreadsheets/d/THIS_PART/edit)
  OLD_SHEET_NAME: 'Sheet1',
  OLD_SESSIONS: ['Session 1'],     // the old session to bring in, exactly as written in the old sheet's Session column
  SESSION_DATE: '',                // date of that session, YYYY-MM-DD (leave empty to work it out from the old weekly numbering)
  TRACK: 'student',                // 'student' or 'staff': which group the old sessions belong to
  // Old system: Session 11 was Friday 18 Sep 2026, one session per week.
  OLD_ANCHOR_DATE: '2026-09-18', OLD_ANCHOR_NUM: 11
};

function previewMigration() { return migrate_(false); }
function runMigration() { return withLock_(() => migrate_(true)); }

function migrate_(apply) {
  if (!MIG.OLD_SPREADSHEET_ID) throw new Error('Fill in MIG.OLD_SPREADSHEET_ID first.');
  const track = requireTrack_(MIG.TRACK);
  const old = SpreadsheetApp.openById(MIG.OLD_SPREADSHEET_ID).getSheetByName(MIG.OLD_SHEET_NAME);
  if (!old) throw new Error('Old sheet "' + MIG.OLD_SHEET_NAME + '" not found.');
  const last = old.getLastRow();
  const raw = last > 1 ? old.getRange(2, 1, last - 1, 8).getValues() : [];
  const want = MIG.OLD_SESSIONS.map(s => String(s).trim().toLowerCase());
  const rows = raw.map(r => ({
    session: String(r[0] || '').split(' (')[0].trim(), title: String(r[1] || '').trim(), time: r[2],
    user: clean_(r[3], LIMITS.user), status: String(r[4] || '').trim(),
    reason: clean_(r[5] === '—' ? '' : r[5], LIMITS.reason), rating: String(r[6] || '').replace(/[^0-9]/g, ''),
    comment: clean_(r[7] === '—' ? '' : r[7], LIMITS.comment)
  })).filter(r => r.user && STATUSES.indexOf(r.status) >= 0 && /^Session\s+\d+$/i.test(r.session))
     .filter(r => !want.length || want.indexOf(r.session.toLowerCase()) >= 0);
  if (!rows.length) { console.log('No old replies found for ' + (want.join(', ') || 'any session') + '. Sessions in the old sheet: ' + [...new Set(raw.map(r => String(r[0] || '').split(' (')[0].trim()).filter(Boolean))].join(', ')); return; }

  const oldNums = [...new Set(rows.map(r => Number(r.session.replace(/\D/g, ''))))].sort((a, b) => a - b);
  const firstNum = oldNums[0];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(MIG.SESSION_DATE) ? MIG.SESSION_DATE : shiftDate_(MIG.OLD_ANCHOR_DATE, (firstNum - MIG.OLD_ANCHOR_NUM) * 7);
  const title = (rows.find(r => r.title && r.title !== 'No Title Set') || {}).title || 'Book Club (old system)';

  // one reply per person: the latest one wins
  const people = {};
  const when = (t) => (t instanceof Date ? t.getTime() : Date.parse(String(t).replace(' ', 'T')) || 0);
  rows.forEach(r => { const k = nameKey_(r.user); if (!people[k] || when(r.time) >= when(people[k].time)) people[k] = r; });
  const list = Object.keys(people).map(k => people[k]);
  const came = list.filter(r => r.status === "I'll Attend");

  const sessions = table_('Sessions');
  const mine = sessions.rows.filter(r => r.track === track).sort((a, b) => Number(b.number) - Number(a.number));
  console.log('Old sessions found: ' + oldNums.map(n => 'Session ' + n).join(', ') + ' -> new "' + TRACKS[track].prefix + ' - Session 1"');
  console.log('Title: ' + title + ' | Date: ' + date + ' | Came (I\'ll Attend): ' + came.length + ' | Names: ' + came.map(r => r.user).join(', '));
  console.log('Existing new sessions moved up by one: ' + (mine.map(r => r.session).join(', ') || 'none'));
  if (!apply) { console.log('PREVIEW only. Nothing changed. Run runMigration to do it.'); return; }

  const prefix = TRACKS[track].prefix + ' - Session ';
  if (sessions.rows.some(r => r.track === track && r.title === title && r.date === date && Number(r.number) === 1))
    throw new Error('It looks like this was already imported (Session 1 has the same title and date). Stopped.');

  // 1) move existing sessions up by one, highest first, with their replies / ratings / check-ins
  const batch = newId_();
  const others = ['Votes', 'Feedback', 'Checkins'].map(n => table_(n));
  mine.forEach(s => {
    const from = s.session, to = prefix + (Number(s.number) + 1);
    archive_(batch, 'Renumbered ' + from + ' -> ' + to + ' (old data import)', 'Sessions', [s]);
    sessions.update(s, { number: Number(s.number) + 1, session: to, updatedAt: nowIso_() });
    others.forEach(t => t.rows.filter(r => r.track === track && r.session === from).forEach(r => t.update(r, { session: to })));
  });

  // 2) the old data as Session 1
  const key = prefix + 1, now = nowIso_();
  sessions.append({ track: track, number: 1, session: key, title: title, author: '', chapter: '', pages: '', date: date,
                    time: '', location: '', createdAt: now, updatedAt: now });
  const checkins = others[2];
  came.forEach(r => checkins.append({ id: newId_(), createdAt: now, track: track, session: key, user: r.user,
                                      userKey: 'name:' + nameKey_(r.user), memberId: '', telegramId: '', method: 'imported' }));
  console.log('Done. ' + key + ' created with ' + came.length + ' attendee(s). New sessions continue from Session 2.');
}
