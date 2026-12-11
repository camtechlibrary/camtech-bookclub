/**
 * CamTech Book Club - attendance backend (Google Apps Script)
 * Version 2
 *
 * Sheets used (created automatically):
 *   Sessions  - one row per reading session
 *   Votes     - one row per person per session (a new answer replaces the old one)
 *   Feedback  - one row per person per rated session
 *   Archive   - rows removed by "Clear history" or "Delete session" are copied here first
 *
 * Script Properties (Project Settings > Script Properties):
 *   ADMIN_KEY               required. The password organisers type on the dashboard.
 *   TELEGRAM_BOT_TOKEN      optional. Needed for announcements and for checking Telegram users.
 *   TELEGRAM_CHAT_STUDENT   optional. Chat ID that gets student session announcements.
 *   TELEGRAM_CHAT_STAFF     optional. Chat ID that gets staff session announcements.
 *   OLD_SCRIPT_URL          optional. Only for importFromOldApi() (one-time move of old data).
 *
 * Every request is a POST with a JSON body sent as text/plain, so the browser
 * can read the reply. GET only returns public session details.
 */

const TRACKS = {
  student: { prefix: 'Student', label: 'Student Reading' },
  staff:   { prefix: 'Staff',   label: 'Staff Reading' }
};

const STATUSES = ["I'll Attend", "Can't Attend", 'Not Sure Yet'];
const RATINGS = ['1', '2', '3', '4', '5'];

const SHEETS = {
  Sessions: ['track', 'number', 'session', 'title', 'author', 'chapter', 'pages', 'date', 'time', 'location', 'createdAt', 'updatedAt'],
  Votes:    ['id', 'createdAt', 'updatedAt', 'track', 'session', 'user', 'userKey', 'telegramId', 'status', 'reason', 'comment'],
  Feedback: ['id', 'createdAt', 'updatedAt', 'track', 'session', 'user', 'userKey', 'telegramId', 'rating'],
  Archive:  ['archivedAt', 'reason', 'sheet', 'data']
};

const LIMITS = { user: 80, reason: 300, comment: 500, title: 200, author: 120, chapter: 80, pages: 40, time: 60, location: 120 };

const MAX_FAILED_LOGINS = 10;      // per 10 minutes, across everyone
const TELEGRAM_MAX_AGE_SEC = 86400; // Telegram login data older than this is ignored

/* ------------------------------------------------------------------ */
/* Entry points                                                        */
/* ------------------------------------------------------------------ */

function doGet(e) {
  const p = (e && e.parameter) || {};
  return respond_(() => {
    if (p.action === 'health') return { ok: true, version: 2 };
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
    case 'vote':          return withLock_(() => submitVote_(body));
    // Organisers only
    case 'login':         requireAdmin_(body); return { ok: true };
    case 'list':          requireAdmin_(body); return listTrack_(body);
    case 'saveSession':   requireAdmin_(body); return withLock_(() => saveSession_(body));
    case 'deleteSession': requireAdmin_(body); return withLock_(() => deleteSession_(body));
    case 'editVote':      requireAdmin_(body); return withLock_(() => editVote_(body));
    case 'deleteVote':    requireAdmin_(body); return withLock_(() => deleteVote_(body));
    case 'clearTrack':    requireAdmin_(body); return withLock_(() => clearTrack_(body));
    default: throw new UserError_('Unknown action: ' + action);
  }
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

function getPublic_(body) {
  const track = requireTrack_(body.track);
  const sessions = readSessions_(track).map(publicSession_);
  return {
    ok: true,
    track: track,
    sessions: sessions,
    activeSession: sessions.length ? sessions[0].session : ''
  };
}

function submitVote_(body) {
  const track = requireTrack_(body.track);
  const sessionKey = requireSession_(track, body.session);
  const status = String(body.status || '');
  if (STATUSES.indexOf(status) < 0) throw new UserError_('Unknown answer.');

  const tgUser = telegramUser_(body.tgInitData);
  const user = clean_(body.user, LIMITS.user);
  if (!user) throw new UserError_('Please enter your full name.');

  const reason = status === "Can't Attend" ? clean_(body.reason, LIMITS.reason) : '';
  if (status === "Can't Attend" && !reason) throw new UserError_('Please give a reason for missing the session.');

  const comment = clean_(body.comment, LIMITS.comment);
  const telegramId = tgUser ? String(tgUser.id) : '';
  const userKey = telegramId ? 'tg:' + telegramId : 'name:' + nameKey_(user);
  const now = nowIso_();

  // One answer per person per session: replace the earlier one.
  const votes = table_('Votes');
  const existing = votes.rows.find(r => r.track === track && r.session === sessionKey && r.userKey === userKey);
  let updated = false;
  if (existing) {
    votes.update(existing, { updatedAt: now, user: user, status: status, reason: reason, comment: comment || existing.comment });
    updated = true;
  } else {
    votes.append({ id: newId_(), createdAt: now, updatedAt: now, track: track, session: sessionKey, user: user,
                   userKey: userKey, telegramId: telegramId, status: status, reason: reason, comment: comment });
  }

  // Optional rating of an earlier session, stored against THAT session.
  let rated = '';
  if (body.rating) {
    const rating = String(body.rating).replace(/[^0-9]/g, '');
    if (RATINGS.indexOf(rating) < 0) throw new UserError_('Rating must be 1 to 5.');
    const ratedSession = requireSession_(track, body.ratedSession);
    const fb = table_('Feedback');
    const old = fb.rows.find(r => r.track === track && r.session === ratedSession && r.userKey === userKey);
    if (old) fb.update(old, { updatedAt: now, user: user, rating: rating });
    else fb.append({ id: newId_(), createdAt: now, updatedAt: now, track: track, session: ratedSession, user: user,
                     userKey: userKey, telegramId: telegramId, rating: rating });
    rated = ratedSession;
  }

  return { ok: true, updated: updated, ratedSession: rated, verifiedTelegram: Boolean(tgUser) };
}

/* ------------------------------------------------------------------ */
/* Organisers                                                          */
/* ------------------------------------------------------------------ */

function listTrack_(body) {
  const track = requireTrack_(body.track);
  const sessions = readSessions_(track).map(publicSession_);
  const votes = table_('Votes').rows.filter(r => r.track === track).map(r => ({
    id: r.id, createdAt: r.createdAt, updatedAt: r.updatedAt, session: r.session, user: r.user,
    userKey: r.userKey, telegram: Boolean(r.telegramId), status: r.status, reason: r.reason, comment: r.comment
  }));
  const feedback = table_('Feedback').rows.filter(r => r.track === track).map(r => ({
    id: r.id, session: r.session, user: r.user, userKey: r.userKey, rating: Number(r.rating) || 0, updatedAt: r.updatedAt
  }));
  return { ok: true, track: track, sessions: sessions, activeSession: sessions.length ? sessions[0].session : '',
           votes: votes, feedback: feedback };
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
  if (created && body.broadcast) telegram = announce_(track, row, body.voteUrl);

  return { ok: true, created: created, session: row.session, telegram: telegram };
}

function deleteSession_(body) {
  const track = requireTrack_(body.track);
  const key = String(body.session || '');
  const sessions = table_('Sessions');
  const row = sessions.rows.find(r => r.track === track && r.session === key);
  if (!row) throw new UserError_('Session not found.');

  const reason = 'deleteSession ' + key;
  const votes = table_('Votes');
  const fb = table_('Feedback');
  const v = votes.rows.filter(r => r.track === track && r.session === key);
  const f = fb.rows.filter(r => r.track === track && r.session === key);
  archive_(reason, 'Sessions', [row]);
  archive_(reason, 'Votes', v);
  archive_(reason, 'Feedback', f);
  votes.removeMany(v);
  fb.removeMany(f);
  sessions.removeMany([row]);
  return { ok: true, removedVotes: v.length, removedFeedback: f.length };
}

function editVote_(body) {
  const votes = table_('Votes');
  const row = votes.rows.find(r => r.id === String(body.id || ''));
  if (!row) throw new UserError_('This record was changed or deleted. Refresh and try again.');

  const status = String(body.status || row.status);
  if (STATUSES.indexOf(status) < 0) throw new UserError_('Unknown answer.');
  const user = clean_(body.user != null ? body.user : row.user, LIMITS.user);
  if (!user) throw new UserError_('Name cannot be empty.');
  const session = body.session ? requireSession_(row.track, body.session) : row.session;
  const userKey = row.telegramId ? row.userKey : 'name:' + nameKey_(user);

  const clash = votes.rows.find(r => r !== row && r.track === row.track && r.session === session && r.userKey === userKey);
  if (clash) throw new UserError_(user + ' already has an answer for that session. Delete one of them first.');

  votes.update(row, {
    updatedAt: nowIso_(), user: user, userKey: userKey, session: session, status: status,
    reason: status === "Can't Attend" ? clean_(body.reason, LIMITS.reason) : '',
    comment: clean_(body.comment, LIMITS.comment)
  });
  return { ok: true };
}

function deleteVote_(body) {
  const votes = table_('Votes');
  const row = votes.rows.find(r => r.id === String(body.id || ''));
  if (!row) throw new UserError_('This record was already deleted. Refresh the page.');
  archive_('deleteVote', 'Votes', [row]);
  votes.removeMany([row]);
  return { ok: true };
}

function clearTrack_(body) {
  const track = requireTrack_(body.track);
  if (String(body.confirm || '') !== 'CLEAR ' + track.toUpperCase()) {
    throw new UserError_('Confirmation text did not match.');
  }
  const reason = 'clearTrack ' + track;
  const out = {};
  ['Votes', 'Feedback', 'Sessions'].forEach(name => {
    const t = table_(name);
    const rows = t.rows.filter(r => r.track === track);
    archive_(reason, name, rows);
    t.removeMany(rows);
    out[name] = rows.length;
  });
  return { ok: true, removed: out };
}

/* ------------------------------------------------------------------ */
/* Telegram                                                            */
/* ------------------------------------------------------------------ */

function telegramUser_(initData) {
  if (!initData) return null;
  const token = prop_('TELEGRAM_BOT_TOKEN');
  if (!token) return null; // cannot check, treat as a normal web vote
  const user = verifyTelegramInitData_(String(initData), token, Math.floor(Date.now() / 1000));
  return user; // null if it failed the check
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

function announce_(track, row, voteUrl) {
  const token = prop_('TELEGRAM_BOT_TOKEN');
  const chat = prop_('TELEGRAM_CHAT_' + track.toUpperCase());
  if (!token || !chat) return { sent: false, note: 'Telegram not set up for this track.' };

  const lines = [
    '📚 ' + TRACKS[track].label + ' - Session ' + row.number,
    '',
    'Book: ' + row.title + ' by ' + row.author
  ];
  if (row.chapter || row.pages) lines.push('Reading: ' + [row.chapter, row.pages ? 'p. ' + row.pages : ''].filter(String).join(', '));
  lines.push('Date: ' + row.date + (row.time ? ', ' + row.time : ''));
  if (row.location) lines.push('Place: ' + row.location);
  if (/^https:\/\//.test(String(voteUrl || ''))) lines.push('', 'Please reply here: ' + voteUrl);

  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chat, text: lines.join('\n'), disable_web_page_preview: true }),
    muteHttpExceptions: true
  });
  const okSend = res.getResponseCode() === 200;
  return { sent: okSend, note: okSend ? 'Announcement sent.' : 'Telegram error ' + res.getResponseCode() };
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function requireAdmin_(body) {
  const expected = prop_('ADMIN_KEY');
  if (!expected) throw new UserError_('ADMIN_KEY is not set in Script Properties.');

  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('failedLogins') || 0);
  if (fails >= MAX_FAILED_LOGINS) throw new UserError_('Too many wrong passwords. Wait 10 minutes.', 'locked');

  if (!safeEqual_(String(body.key || ''), expected)) {
    cache.put('failedLogins', String(fails + 1), 600);
    throw new UserError_('Wrong organiser password.', 'unauthorized');
  }
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ------------------------------------------------------------------ */
/* Sheet helpers                                                       */
/* ------------------------------------------------------------------ */

function spreadsheet_() {
  const id = prop_('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(name);
  const headers = SHEETS[name];
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Plain text everywhere, so a name like "=IMPORTXML(...)" is never run as a formula.
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  }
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
      // Bottom-up so earlier row numbers stay correct.
      list.map(r => r._row).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
      const gone = new Set(list);
      for (let i = rows.length - 1; i >= 0; i--) if (gone.has(rows[i])) rows.splice(i, 1);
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

function archive_(reason, sheetName, rows) {
  if (!rows.length) return;
  const sh = sheet_('Archive');
  const now = nowIso_();
  const lines = rows.map(r => {
    const copy = Object.assign({}, r);
    delete copy._row;
    return [now, reason, sheetName, JSON.stringify(copy)];
  });
  sh.getRange(sh.getLastRow() + 1, 1, lines.length, 4).setNumberFormat('@').setValues(lines);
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

function requireSession_(track, key) {
  const k = String(key || '');
  const found = table_('Sessions').rows.find(r => r.track === track && r.session === k);
  if (!found) throw new UserError_('That session does not exist. Please refresh the page.');
  return k;
}

function clean_(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function nameKey_(name) {
  return String(name).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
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

/** Creates the four sheets. Safe to run more than once. */
function setup() {
  Object.keys(SHEETS).forEach(sheet_);
  if (!prop_('ADMIN_KEY')) {
    console.warn('Remember to add ADMIN_KEY in Project Settings > Script Properties.');
  }
}

/**
 * Copies data from the OLD web app into the new sheets.
 * 1. Put the old /exec link in Script Property OLD_SCRIPT_URL.
 * 2. Run this BEFORE you change the old deployment.
 * Old ratings were labelled "rate past session", so each one is stored
 * against the session before the one it was sent with.
 */
function importFromOldApi() {
  const url = prop_('OLD_SCRIPT_URL');
  if (!url) throw new Error('Set OLD_SCRIPT_URL in Script Properties first.');
  const data = JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
  const result = importOldData_(data);
  console.log(JSON.stringify(result));
  return result;
}

function importOldData_(data) {
  const now = nowIso_();
  const sessions = table_('Sessions');
  const votes = table_('Votes');
  const fb = table_('Feedback');
  const keyRe = /^(Student|Staff)\s*-\s*Session\s+(\d+)/i;
  const count = { sessions: 0, votes: 0, replaced: 0, feedback: 0, skipped: 0 };

  const ensureSession = (raw, details) => {
    const m = String(raw || '').match(keyRe);
    if (!m) return null;
    const track = m[1].toLowerCase();
    const number = Number(m[2]);
    const key = TRACKS[track].prefix + ' - Session ' + number;
    let row = sessions.rows.find(r => r.track === track && r.session === key);
    if (!row) {
      const d = details || {};
      let date = String(d.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = '';
      const time = String(d.time || '').split('•').pop().trim();
      row = { track: track, number: number, session: key, title: clean_(d.title || '(imported)', LIMITS.title),
              author: clean_(String(d.author || '').replace(/^by\s+/i, ''), LIMITS.author),
              chapter: clean_(d.chapter, LIMITS.chapter), pages: clean_(d.page || d.pages, LIMITS.pages),
              date: date, time: clean_(time, LIMITS.time), location: clean_(d.location, LIMITS.location),
              createdAt: now, updatedAt: now };
      sessions.append(row);
      count.sessions++;
    }
    return row;
  };

  const details = data.details || {};
  Object.keys(details).forEach(k => ensureSession(k, details[k]));

  const list = data.votes || (Array.isArray(data) ? data : []);
  list.forEach(v => {
    const s = ensureSession(String(v.session || '').split(' (')[0], null);
    const user = clean_(v.user, LIMITS.user);
    const status = STATUSES.indexOf(v.status) >= 0 ? v.status : (/not sure/i.test(v.status || '') ? 'Not Sure Yet' : '');
    if (!s || !user || !status) { count.skipped++; return; }
    const userKey = 'name:' + nameKey_(user);
    const when = v.timestamp ? new Date(v.timestamp).toISOString() : now;
    const rowData = { updatedAt: when, user: user, status: status,
                      reason: status === "Can't Attend" ? clean_(v.reason, LIMITS.reason) : '',
                      comment: clean_(v.comment, LIMITS.comment) };
    const old = votes.rows.find(r => r.track === s.track && r.session === s.session && r.userKey === userKey);
    if (old) { votes.update(old, rowData); count.replaced++; }
    else {
      votes.append(Object.assign({ id: newId_(), createdAt: when, track: s.track, session: s.session,
                                   userKey: userKey, telegramId: '' }, rowData));
      count.votes++;
    }

    const rating = String(v.rating || '').replace(/[^0-9]/g, '');
    if (RATINGS.indexOf(rating) >= 0 && Number(s.number) > 1) {
      const prevKey = TRACKS[s.track].prefix + ' - Session ' + (Number(s.number) - 1);
      const prev = sessions.rows.find(r => r.track === s.track && r.session === prevKey);
      if (prev) {
        const oldFb = fb.rows.find(r => r.track === s.track && r.session === prevKey && r.userKey === userKey);
        if (oldFb) fb.update(oldFb, { updatedAt: when, rating: rating });
        else fb.append({ id: newId_(), createdAt: when, updatedAt: when, track: s.track, session: prevKey,
                         user: user, userKey: userKey, telegramId: '', rating: rating });
        count.feedback++;
      }
    }
  });
  return count;
}
