// Organiser dashboard for both tracks: dashboard.html?track=student or ?track=staff
(function () {
  const { C, api, el, formatDate, todayIso, sessionLabel, readingText, csvCell, getStored, setStored, shiftIso, siteBase } = window.BC;
  const TRACK = BC.getTrack();
  const T = C.TRACKS[TRACK];
  const KEY_NAME = "bookclub_admin_key";      // backup password
  const TOKEN_NAME = "bookclub_admin_login";  // email login

  const state = {
    sessions: [], votes: [], feedback: [], checkins: [], archive: [], today: todayIso(), active: "",
    loaded: false, busy: false, editId: "", editSession: "", view: "replies", qrSession: ""
  };
  const savedToken = getStored(TOKEN_NAME), savedKey = getStored(KEY_NAME);
  let auth = savedToken ? { token: savedToken } : savedKey ? { key: savedKey } : null;
  let googleReady = false;
  let inflight = null;
  const $ = id => document.getElementById(id);

  const SORTS = {
    replies: [["session", "Newest session first"], ["name", "Name A-Z"], ["status", "Response"], ["came", "Attended first"], ["updated", "Last updated"]],
    members: [["came", "Most sessions attended"], ["rate", "Highest show-up rate"], ["name", "Name A-Z"], ["last", "Most recent"]]
  };

  // ---------- setup ----------
  BC.applyTheme(TRACK);
  document.title = `CamTech Library System - ${T.label} Dashboard`;
  $("navTitle").textContent = `${T.label} Console`;
  $("trackBadge").textContent = `${T.icon} ${T.label} Track`;
  $("pageTitle").textContent = `${T.label} Attendance`;
  document.querySelectorAll(".dash-switch-link").forEach(a => a.classList.toggle("active", a.dataset.track === TRACK));

  $("loginForm").addEventListener("submit", onLogin);
  $("btnUsePassword").addEventListener("click", showPassword);
  $("btnLogout").addEventListener("click", logout);
  $("filterSession").addEventListener("change", render);
  $("btnAddSession").addEventListener("click", () => openSessionModal(null));
  $("btnEditSession").addEventListener("click", () => openSessionModal(selectedOrActive()));
  $("btnSaveSession").addEventListener("click", saveSession);
  $("btnDeleteSession").addEventListener("click", deleteSession);
  $("btnSaveEdit").addEventListener("click", saveEdit);
  $("btnRefresh").addEventListener("click", () => load(false));
  $("btnAddPerson").addEventListener("click", openPerson);
  $("personForm").addEventListener("submit", savePerson);
  $("btnCsv").addEventListener("click", exportCsv);
  $("btnReport").addEventListener("click", openReport);
  $("btnReportSessions").addEventListener("click", () => exportReport("sessions"));
  $("btnReportMembers").addEventListener("click", () => exportReport("members"));
  $("btnClear").addEventListener("click", clearHistory);
  $("copyVoteLinkBtn").addEventListener("click", e => copyLink(e.currentTarget, siteBase() + "?track=" + TRACK));
  $("copyFeedbackLinkBtn").addEventListener("click", e => copyLink(e.currentTarget, siteBase() + "feedback.html?track=" + TRACK));
  $("btnCheckinQr").addEventListener("click", openQr);
  $("btnAddWalkin").addEventListener("click", addWalkin);
  $("btnCopyQrLink").addEventListener("click", e => copyLink(e.currentTarget, $("qrLink").href));
  $("totalPages").addEventListener("input", calcPages);
  $("totalMembers").addEventListener("input", calcPages);
  $("searchBox").addEventListener("input", renderView);
  $("sortBox").addEventListener("change", renderView);
  document.querySelectorAll(".view-tab").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => closeModal(b.dataset.close)));
  fillSort();

  if (auth) { closeModal("loginModal"); showWho(); load(false); } else { showLogin(); }

  setInterval(() => {
    if (!auth || document.hidden || anyModalOpen() || state.view === "archive") return;
    load(true);
  }, C.REFRESH_MS);

  // ---------- login ----------
  function showLogin(message) {
    $("loginModal").style.display = "flex";
    $("navEmail").textContent = "";
    showError("loginError", message || "");
    setupGoogle();
  }

  function showPassword() {
    $("passwordBox").hidden = false;
    $("btnUsePassword").hidden = true;
    $("adminKey").focus();
  }

  // The Google button. If email login is not set up or cannot load, the password box opens instead.
  async function setupGoogle() {
    if (googleReady) return;
    googleReady = true;
    try {
      const { googleClientId } = await api("loginInfo");
      if (!googleClientId) throw new Error("Email login is not set up yet.");
      await new Promise((resolve, reject) => {
        const sc = document.createElement("script");
        sc.src = "https://accounts.google.com/gsi/client";
        sc.onload = resolve;
        sc.onerror = () => reject(new Error("Could not load Google sign-in."));
        document.head.appendChild(sc);
      });
      window.google.accounts.id.initialize({ client_id: googleClientId, callback: r => onGoogle(r.credential), ux_mode: "popup" });
      $("googleBox").textContent = "";
      window.google.accounts.id.renderButton($("googleBox"), { type: "standard", theme: "outline", size: "large", text: "signin_with", width: 300 });
    } catch (err) {
      googleReady = false;
      $("googleBox").textContent = (err.code === "error" ? "Email login is not set up yet." : err.message) + " Use the password for now.";
      showPassword();
    }
  }

  async function onGoogle(credential) {
    showError("loginError", "");
    $("loginNote").textContent = "Checking your email...";
    try {
      const r = await api("googleLogin", { credential, remember: $("rememberKey").checked });
      finishLogin({ token: r.token });
    } catch (err) {
      showError("loginError", err.message);
    } finally {
      $("loginNote").textContent = "Log in with your CamTech school email. Only admins of the Book Club can open this page.";
    }
  }

  async function onLogin(e) {
    e.preventDefault();
    const key = $("adminKey").value;
    if (!key || $("passwordBox").hidden) return;
    $("btnLogin").disabled = true;
    try {
      await api("login", { key });
      $("adminKey").value = "";
      finishLogin({ key });
    } catch (err) {
      showError("loginError", err.message);
    } finally {
      $("btnLogin").disabled = false;
    }
  }

  function finishLogin(login) {
    auth = login;
    const remember = $("rememberKey").checked;
    setStored(KEY_NAME, "");
    setStored(TOKEN_NAME, "");
    if (login.token) setStored(TOKEN_NAME, login.token, remember); else setStored(KEY_NAME, login.key, remember);
    closeModal("loginModal");
    showWho();
    load(false);
  }

  function forgetLogin() {
    auth = null;
    setStored(KEY_NAME, "");
    setStored(TOKEN_NAME, "");
  }

  function showWho() {
    $("navEmail").textContent = auth && auth.token ? auth.token.split("|")[0] : "";
  }

  function logout() {
    forgetLogin();
    Object.assign(state, { votes: [], feedback: [], checkins: [], sessions: [], archive: [] });
    render();
    showLogin();
  }

  async function adminApi(action, data) {
    const used = auth;
    try {
      return await api(action, Object.assign({ track: TRACK }, data || {}, used));
    } catch (err) {
      if ((err.code === "unauthorized" || err.code === "locked") && used === auth) {
        forgetLogin();
        ["editModal", "sessionModal", "qrModal", "reportModal", "personModal"].forEach(closeModal);
        showLogin(err.message);
      }
      throw err;
    }
  }

  // ---------- data ----------
  async function load(silent) {
    if (inflight) {
      if (silent) return;
      await inflight.catch(() => {});
    }
    inflight = doLoad(silent);
    try { await inflight; } finally { inflight = null; }
  }

  async function doLoad(silent) {
    state.busy = true;
    if (!silent && !state.loaded) tableMessage("Loading...");
    try {
      const data = await adminApi("list");
      state.sessions = data.sessions || [];
      state.votes = data.votes || [];
      state.feedback = data.feedback || [];
      state.checkins = data.checkins || [];
      state.today = data.today || todayIso();
      state.active = data.activeSession || "";
      state.loaded = true;
      fillSessionFilter();
      if (state.view === "archive") await loadArchive();
      render();
      if (!state.portalChecked) { state.portalChecked = true; sendPoints(true); }
      $("syncStatus").textContent = `Last updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · auto refresh every ${Math.round(C.REFRESH_MS / 1000)}s`;
    } catch (err) {
      if (err.code === "unauthorized" || err.code === "locked") return;
      if (!silent || !state.loaded) tableMessage("Could not load data: " + err.message, true);
      $("syncStatus").textContent = "Sync failed: " + err.message;
    } finally {
      state.busy = false;
    }
  }

  async function loadArchive() {
    const data = await adminApi("listArchive");
    state.archive = data.batches || [];
  }

  const sessionByKey = key => state.sessions.find(s => s.session === key) || null;
  const selectedKey = () => $("filterSession").value || "ALL";
  const selectedOrActive = () => sessionByKey(selectedKey() === "ALL" ? state.active : selectedKey());

  function fillSessionFilter() {
    const select = $("filterSession");
    const prev = select.value;
    select.replaceChildren(el("option", { value: "ALL", text: `All ${T.label} sessions` }));
    state.sessions.forEach(s => select.appendChild(el("option", {
      value: s.session,
      text: `${sessionLabel(s.session)}${s.date ? " · " + s.date : ""}${s.session === state.active && !(s.date && s.date < state.today) ? " (Next)" : ""}`
    })));
    const keys = state.sessions.map(s => s.session);
    select.value = prev && (prev === "ALL" || keys.includes(prev)) ? prev : (state.active || "ALL");
  }

  // ---------- attendance logic ----------
  // Same person: same Telegram/ID/name key; if both gave an ID, the IDs must match; otherwise same name.
  const samePerson = (a, b) => {
    if (a.userKey === b.userKey) return true;
    if (a.email && b.email) return a.email === b.email;
    if (a.memberId && b.memberId) return a.memberId === b.memberId;
    return Boolean(a.nameKey) && a.nameKey === b.nameKey;
  };

  function checkinFor(vote) {
    return state.checkins.find(c => c.session === vote.session && samePerson(c, vote)) || null;
  }
  function ratingFor(p) {
    const f = state.feedback.find(x => x.session === p.session && samePerson(x, p));
    return f || null;
  }
  function walkinsFor(sessionKey) {
    const votes = state.votes.filter(v => v.session === sessionKey);
    return state.checkins.filter(c => c.session === sessionKey && !votes.some(v => samePerson(c, v)));
  }
  // A session is over the day after its date; only then can someone be a no-show.
  const sessionHappened = s => Boolean(s && s.date && s.date < state.today);

  // ---------- render ----------
  function render() {
    renderSideCard();
    renderMetrics();
    renderView();
  }

  function setView(view) {
    state.view = view;
    document.querySelectorAll(".view-tab").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    $("viewTools").style.visibility = view === "archive" ? "hidden" : "visible";
    fillSort();
    if (view === "archive") {
      tableMessage("Loading deleted items...");
      loadArchive().then(renderView, err => tableMessage("Could not load: " + err.message, true));
    } else renderView();
  }

  function fillSort() {
    const list = SORTS[state.view] || [];
    $("sortBox").replaceChildren(...list.map(([v, t]) => el("option", { value: v, text: "Sort: " + t })));
  }

  function renderView() {
    if (state.view === "members") return renderMembers();
    if (state.view === "archive") return renderArchive();
    return renderReplies();
  }

  function setHead(cols) {
    $("tableHead").replaceChildren(el("tr", null, cols.map(c => el("th", { text: c }))));
  }

  function matchesSearch(...fields) {
    const q = $("searchBox").value.trim().toLowerCase();
    if (!q) return true;
    return fields.some(f => String(f || "").toLowerCase().includes(q));
  }

  function renderSideCard() {
    const s = selectedOrActive();
    $("sideCardLabel").textContent = selectedKey() !== "ALL" ? "Selected session" : sessionHappened(s) ? "Latest session" : "Next session";
    $("btnCheckinQr").disabled = !s;
    if (!s) {
      $("sideCardBookTitle").textContent = `No ${T.label} session yet`;
      $("sideCardBookAuthor").textContent = "Click \"Add Session\" to create Session 1.";
      ["sideCardSession", "sideCardReading", "sideCardDate", "sideCardTime", "sideCardLocation"].forEach(id => { $(id).textContent = "—"; });
      return;
    }
    $("sideCardBookTitle").textContent = s.title;
    $("sideCardBookAuthor").textContent = s.author ? "by " + s.author : "";
    $("sideCardSession").textContent = sessionLabel(s.session);
    $("sideCardReading").textContent = readingText(s) || "Not set";
    $("sideCardDate").textContent = (formatDate(s.date) || "Date not set") + (s.date === state.today ? " (today)" : s.date && s.date < state.today ? " (done)" : "");
    $("sideCardTime").textContent = s.time || C.DEFAULT_TIME;
    $("sideCardLocation").textContent = s.location || C.DEFAULT_LOCATION;
  }

  function renderReplies() {
    setHead(["Participant", "Session", "Response", "Can't join reason", "Confirm", "Comment", "Actions"]);
    const key = selectedKey();
    const votes = key === "ALL" ? state.votes : state.votes.filter(v => v.session === key);
    const keys = key === "ALL" ? state.sessions.map(s => s.session) : [key];
    const walkins = keys.flatMap(walkinsFor).map(c => ({ walkin: true, ...c, status: "", reason: "", comment: "" }));
    let rows = votes.map(v => ({ ...v, checkin: checkinFor(v) })).concat(walkins.map(w => ({ ...w, checkin: w })));
    rows = rows.filter(r => matchesSearch(r.user, r.memberId, r.email, r.comment, r.reason, r.status, sessionLabel(r.session)));

    const num = r => sessionByKey(r.session)?.number || 0;
    const sort = $("sortBox").value;
    const statusOrder = { "I'll Attend": 0, "Not Sure Yet": 1, "Can't Attend": 2, "": 3 };
    rows.sort((a, b) => {
      if (sort === "name") return String(a.user).localeCompare(String(b.user));
      if (sort === "status") return statusOrder[a.status] - statusOrder[b.status] || String(a.user).localeCompare(String(b.user));
      if (sort === "came") return (b.checkin ? 1 : 0) - (a.checkin ? 1 : 0) || String(a.user).localeCompare(String(b.user));
      if (sort === "updated") return String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""));
      return num(b) - num(a) || String(a.user).localeCompare(String(b.user));
    });

    if (!rows.length) {
      return tableMessage(!state.sessions.length ? `No ${T.label} sessions yet. Click "Add Session" to start Session 1.`
        : $("searchBox").value ? "No matches for your search." : "No replies yet for this selection.");
    }

    $("tableBody").replaceChildren(...rows.map(r => {
      const s = sessionByKey(r.session);
      let badge = "badge-none";
      if (r.status === "I'll Attend") badge = "badge-attend";
      else if (r.status === "Can't Attend") badge = "badge-cant";
      else if (r.status === "Not Sure Yet") badge = "badge-unsure";
      // Confirm: the admin marks each person Attended or Absent during / after the meeting
      const absent = !r.checkin && Boolean(s && s.date && s.date <= state.today);   // from the meeting day on, not ticked = absent
      const setTo = want => () => { if (Boolean(r.checkin) !== want) toggleCame(r); };
      const cameBtn = el("div", { class: "confirm-group" },
        el("button", { type: "button", class: "btn-came" + (r.checkin ? " yes" : ""), title: "Confirm this person attended", text: "✓ Attended", onclick: setTo(true) }),
        el("button", { type: "button", class: "btn-came" + (absent ? " noshow" : ""), title: "Confirm this person did not come", text: "✗ Absent", onclick: setTo(false) })
      );
      return el("tr", null,
        el("td", null, el("strong", { text: r.user }),
          r.email ? el("div", { class: "cell-muted", text: r.email }) : r.memberId ? el("div", { class: "cell-muted", text: "ID " + r.memberId }) : null,
          r.telegram ? el("span", { class: "tg-tag", title: "Checked through Telegram", text: "TG" }) : null),
        el("td", { class: "cell-muted", text: sessionLabel(r.session) }),
        el("td", null, r.walkin ? el("span", { class: "badge badge-walkin", text: "Walk-in" }) : el("span", { class: "badge " + badge, text: r.status })),
        el("td", { class: "cell-reason", text: r.reason || "—" }),
        el("td", null, cameBtn, r.checkin ? portalNote(r.checkin) : null),
        el("td", { class: "cell-comment", text: r.comment || "—" }),
        el("td", null, r.walkin ? null : el("div", { class: "btn-btn-group" },
          el("button", { type: "button", class: "btn-edit", text: "Edit", onclick: () => openEdit(r.id) }),
          el("button", { type: "button", class: "btn-delete", text: "Delete", onclick: () => deleteVote(r.id) })
        ))
      );
    }));
  }

  function memberRows() {
    const people = new Map();
    const keyOf = p => (p.email ? "email:" + p.email : p.memberId ? "id:" + p.memberId : "name:" + p.nameKey);
    const get = p => {
      const k = keyOf(p);
      if (!people.has(k)) people.set(k, { name: p.user, memberId: p.memberId || "", email: p.email || "", replied: new Set(), yes: new Set(), came: new Set(), ratings: [], last: "" });
      const m = people.get(k);
      m.name = p.user || m.name;
      if (p.memberId) m.memberId = p.memberId;
      return m;
    };
    const dateOf = key => sessionByKey(key)?.date || "";
    state.votes.forEach(v => { const m = get(v); m.replied.add(v.session); if (v.status === "I'll Attend") m.yes.add(v.session); if (dateOf(v.session) > m.last) m.last = dateOf(v.session); });
    state.checkins.forEach(c => { const m = get(c); m.came.add(c.session); if (dateOf(c.session) > m.last) m.last = dateOf(c.session); });
    state.feedback.forEach(f => { get(f).ratings.push(f.rating); });
    const held = state.sessions.filter(sessionHappened).map(s => s.session);
    return [...people.values()].map(m => {
      const yesHeld = [...m.yes].filter(k => held.includes(k));
      const showed = yesHeld.filter(k => m.came.has(k)).length;
      return Object.assign(m, {
        repliedN: m.replied.size, yesN: m.yes.size, cameN: m.came.size,
        noShowN: yesHeld.length - showed,
        rate: yesHeld.length ? showed / yesHeld.length : null,
        avg: m.ratings.length ? m.ratings.reduce((a, b) => a + b, 0) / m.ratings.length : null,
        streak: streak(m.came)
      });
    });
  }

  // Number of most recent held sessions in a row that this person attended.
  function streak(cameSet) {
    const held = state.sessions.filter(sessionHappened).sort((a, b) => b.date.localeCompare(a.date));
    let n = 0;
    for (const s of held) { if (cameSet.has(s.session)) n++; else break; }
    return n;
  }

  function renderMembers() {
    setHead(["Member", "Replies", "Said yes", "Attended", "Absent", "Show-up rate", "Streak", "Last session"]);
    let rows = memberRows().filter(m => matchesSearch(m.name, m.memberId, m.email));
    const sort = $("sortBox").value;
    rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "rate") return (b.rate ?? -1) - (a.rate ?? -1) || b.cameN - a.cameN;
      if (sort === "last") return b.last.localeCompare(a.last);
      return b.cameN - a.cameN || a.name.localeCompare(b.name);
    });
    if (!rows.length) return tableMessage($("searchBox").value ? "No matches for your search." : "No members yet.");
    $("tableBody").replaceChildren(...rows.map(m => el("tr", null,
      el("td", null, el("strong", { text: m.name }), m.email ? el("div", { class: "cell-muted", text: m.email }) : m.memberId ? el("div", { class: "cell-muted", text: "ID " + m.memberId }) : null),
      el("td", { text: m.repliedN }),
      el("td", { text: m.yesN }),
      el("td", { text: m.cameN }),
      el("td", { class: m.noShowN ? "cell-reason" : "", text: m.noShowN }),
      el("td", { text: m.rate == null ? "—" : Math.round(m.rate * 100) + "%" }),
      el("td", { text: m.streak ? "🔥 " + m.streak : "—" }),
      el("td", { class: "cell-muted", text: m.last || "—" })
    )));
  }

  function renderArchive() {
    setHead(["When", "What", "Items", "Status", ""]);
    if (!state.archive.length) return tableMessage("Nothing has been deleted.");
    const names = { Sessions: "session", Votes: "reply", Feedback: "rating", Checkins: "check-in" };
    $("tableBody").replaceChildren(...state.archive.map(b => el("tr", null,
      el("td", { class: "cell-muted", text: new Date(b.archivedAt).toLocaleString() }),
      el("td", { text: b.reason }),
      el("td", { class: "cell-muted", text: Object.entries(b.counts).map(([k, n]) => `${n} ${names[k] || k}${n === 1 ? "" : "s"}`).join(", ") }),
      el("td", { text: b.restoredAt ? "Restored" : "Deleted" }),
      el("td", null, b.restoredAt ? null : el("button", { type: "button", class: "btn-edit", text: "Restore", onclick: () => restore(b) }))
    )));
  }

  function tableMessage(text, isError) {
    if (!$("tableHead").children.length) setHead([""]);
    $("tableBody").replaceChildren(el("tr", null,
      el("td", { colSpan: 9, class: "table-msg" + (isError ? " error" : ""), text })));
  }

  function renderMetrics() {
    const key = selectedKey();
    const focusKey = key === "ALL" ? state.active : key;
    const rows = key === "ALL" ? state.votes : state.votes.filter(v => v.session === key);
    const count = status => rows.filter(v => v.status === status).length;
    $("countAttend").textContent = count("I'll Attend");
    $("countCant").textContent = count("Can't Attend");
    $("countUnsure").textContent = count("Not Sure Yet");

    const keys = key === "ALL" ? state.sessions.map(s => s.session) : [key];
    const came = state.checkins.filter(c => keys.includes(c.session)).length;
    const walk = keys.reduce((n, k) => n + walkinsFor(k).length, 0);
    const meetingDayOrLater = x => Boolean(x && x.date && x.date <= state.today);
    const noShow = rows.filter(v => meetingDayOrLater(sessionByKey(v.session)) && !checkinFor(v)).length;   // same rule as the red Absent button
    $("countCame").textContent = came;
    $("cameSub").textContent = `${noShow} absent`;

    const fb = key === "ALL" ? state.feedback : state.feedback.filter(f => f.session === key);
    if (fb.length) {
      $("avgRating").textContent = (fb.reduce((a, f) => a + f.rating, 0) / fb.length).toFixed(1);
      $("ratingCount").textContent = `${fb.length} rating${fb.length === 1 ? "" : "s"}`;
    } else {
      $("avgRating").textContent = "—";
      $("ratingCount").textContent = "no ratings yet";
    }

    const focusRows = state.votes.filter(v => v.session === focusKey);
    $("totalMembers").value = focusRows.filter(v => v.status === "I'll Attend").length;
    calcPages();
    renderBanner(focusKey, focusRows);
  }

  function renderBanner(key, rows) {
    const banner = $("statusBanner");
    const text = $("statusBannerText");
    const pct = $("statusPercentage");
    pct.textContent = "";
    if (!key) {
      banner.className = "status-alert-banner banner-neutral";
      text.textContent = `ℹ️ ${T.label}: no sessions yet. Click "Add Session" to create Session 1.`;
      return;
    }
    const s = sessionByKey(key);
    const name = sessionLabel(key);
    const total = rows.length;
    const attend = rows.filter(v => v.status === "I'll Attend").length;
    const unsure = rows.filter(v => v.status === "Not Sure Yet").length;

    if (sessionHappened(s)) {
      const came = state.checkins.filter(c => c.session === key).length;
      banner.className = "status-alert-banner banner-neutral";
      text.textContent = `📘 ${name} is finished: ${came} attended, ${attend} had said yes.`;
      return;
    }
    if (total) pct.textContent = `${attend} of ${total} replies say they will attend (${Math.round(attend / total * 100)}%)`;
    if (total < C.MIN_RESPONSES) {
      banner.className = "status-alert-banner banner-neutral";
      text.textContent = `⏳ ${name}: waiting for replies (${total} so far, status shows after ${C.MIN_RESPONSES}).`;
    } else if (attend / total >= C.CONFIRM_RATE) {
      banner.className = "status-alert-banner banner-confirmed";
      text.textContent = `✅ ${name} looks confirmed: at least ${Math.round(C.CONFIRM_RATE * 100)}% of replies will attend.`;
    } else if ((attend + unsure) / total >= C.CONFIRM_RATE) {
      banner.className = "status-alert-banner banner-pending";
      text.textContent = `🤔 ${name} is not confirmed yet: it depends on the ${unsure} "Not Sure" replies.`;
    } else {
      banner.className = "status-alert-banner banner-canceled";
      text.textContent = `⚠️ ${name} has low turnout: under ${Math.round(C.CONFIRM_RATE * 100)}% will attend. Consider postponing.`;
    }
  }

  function calcPages() {
    const pages = parseInt($("totalPages").value, 10) || 0;
    const members = parseInt($("totalMembers").value, 10) || 0;
    $("pageResult").textContent = members <= 0
      ? "No confirmed members yet."
      : `Each member reads about ${Math.ceil(pages / members)} pages (${pages} ÷ ${members}).`;
  }

  // ---------- attendance actions ----------
  // Sends the confirmed attendance to the e-book portal. Waits a moment, so ticking many people sends once.
  let sendTimer = 0, sendingPoints = false, sendAgain = false;
  function sendPoints(quiet) {
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => sendPointsNow(quiet), quiet ? 0 : 1200);
  }
  async function sendPointsNow(quiet) {
    if (sendingPoints) { sendAgain = true; return; }
    sendingPoints = true;
    try {
      const r = await adminApi("syncPortal");
      state.portal = r.status || {};
      state.portalPoints = r.points;
      state.portalError = "";
      const msg = [r.added ? `${r.added} got +${r.points} points` : "", r.removed ? `${r.removed} had points taken back` : ""].filter(Boolean).join(", ");
      if (msg) toast(`E-book portal updated: ${msg}.`);
    } catch (err) {
      state.portalError = err.message;
      if (!quiet) toast("Attendance is saved, but the points were not sent. " + err.message, true);
    }
    sendingPoints = false;
    if (state.loaded && state.view !== "archive") renderView();
    if (sendAgain) { sendAgain = false; sendPoints(); }
  }
  function portalNote(c) {
    const st = (state.portal || {})[c.id];
    if (st === "ok") return el("div", { class: "portal-note ok", text: `+${state.portalPoints} on e-book portal` });
    if (st === "none") return el("div", { class: "portal-note bad", title: "Ask them to register on the e-book portal with this email, or correct the email with Edit.", text: c.email ? "No portal account with this email" : "No portal account found: add email" });
    if (st === "later") return el("div", { class: "portal-note", text: "Points are given on the session day" });
    return state.portalError ? el("div", { class: "portal-note bad", title: state.portalError, text: "Points not sent yet" }) : el("div", { class: "portal-note", text: "Sending points..." });
  }

  async function toggleCame(r) {
    try {
      await adminApi("setAttendance", r.walkin || !r.id
        ? { session: r.session, user: r.user, memberId: r.memberId, email: r.email, attended: !r.checkin }
        : { session: r.session, voteId: r.id, attended: !r.checkin });
      await load(false);
      sendPoints();
    } catch (err) { toast("Not changed: " + err.message, true); }
  }

  // Someone who came but never replied (replies close after the session day)
  function openPerson() {
    const s = selectedOrActive();
    if (!s) return toast("Add a session first.", true);
    if (s.date && s.date > state.today) return toast(`${sessionLabel(s.session)} has not happened yet. Ask them to reply with the vote link.`, true);
    state.personSession = s.session;
    $("personNote").textContent = `${sessionLabel(s.session)}: ${s.title}${s.date ? " (" + formatDate(s.date) + ")" : ""}`;
    $("personName").value = $("personEmail").value = "";
    showError("personError", "");
    openModal("personModal");
    $("personName").focus();
  }
  async function savePerson(e) {
    e.preventDefault();
    const user = $("personName").value.trim();
    let email = $("personEmail").value.trim().toLowerCase();
    if (!user) return showError("personError", "Please enter the full name.");
    if (email && !email.includes("@")) email += "@camtech.edu.kh";
    await withButton("btnSavePerson", async () => {
      await adminApi("setAttendance", { session: state.personSession, user, email, attended: true });
      toast(`${user} marked as Attended.`);
      $("personName").value = $("personEmail").value = "";
      $("personName").focus();
      await load(false);
      sendPoints();
    }, "personError");
  }

  function openQr() {
    const s = selectedOrActive();
    if (!s) return;
    state.qrSession = s.session;
    const url = `${siteBase()}checkin.html?track=${TRACK}&session=${encodeURIComponent(s.session)}&code=${s.checkinCode}`;
    $("qrTitle").textContent = `📱 Check-in: ${sessionLabel(s.session)} · ${s.title}`;
    $("qrNote").textContent = s.date === state.today
      ? "Show this on the screen at the session. People scan it and tap \"I'm here\"."
      : `Self check-in only works on the session day (${s.date || "no date set"}). You can still add walk-ins here.`;
    $("qrCode").textContent = s.checkinCode;
    $("qrLink").href = url;
    const box = $("qrBox");
    box.replaceChildren();
    if (window.QRCode) new window.QRCode(box, { text: url, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M });
    else box.appendChild(el("p", { class: "login-note", text: "QR picture could not load. Share the link or the code instead." }));
    $("walkName").value = "";
    $("walkId").value = "";
    showError("qrError", "");
    openModal("qrModal");
  }

  async function addWalkin() {
    const user = $("walkName").value.trim();
    if (!user) return showError("qrError", "Please enter a name.");
    await withButton("btnAddWalkin", async () => {
      await adminApi("setAttendance", { session: state.qrSession, user, memberId: $("walkId").value.trim(), attended: true });
      toast(`${user} marked as came.`);
      $("walkName").value = "";
      $("walkId").value = "";
      $("walkName").focus();
      await load(false);
    }, "qrError");
  }

  // ---------- sessions ----------
  // Default date for a new session: one week after the latest session, on this track's day
  // (students Saturday, staff Friday). Example: Session 1 on 19 Dec -> Session 2 on 26 Dec.
  const weekdayOf = iso => new Date(iso + "T12:00:00Z").getUTCDay();
  function onTrackDay(iso, forward = true) {
    const want = typeof T.weekday === "number" ? T.weekday : weekdayOf(iso);
    let d = iso, n = 0;
    while (weekdayOf(d) !== want && n++ < 7) d = shiftIso(d, forward ? 1 : -1);
    return d;
  }
  const closedOn = iso => (C.CLOSED || []).find(x => iso >= x.from && iso <= x.to) || null;
  function openDay(iso) {
    let d = iso;
    for (let n = 0; closedOn(d) && n < 60; n++) d = shiftIso(d, 7);
    return d;
  }
  function showClosed() {
    const x = closedOn($("sessDate").value);
    $("sessDateNote").textContent = x ? `${x.name}: no classes on this day. You can still use it.` : "";
  }
  function dateForNumber(num) {
    const dated = state.sessions.filter(x => x.date && x.number).sort((a, b) => b.number - a.number);
    if (!dated.length) return openDay(onTrackDay(state.today));            // first session: next meeting day from today
    const last = dated[0];
    if (num <= last.number) return onTrackDay(shiftIso(last.date, 7 * (num - last.number)));
    let d = last.date;
    for (let i = last.number; i < num; i++) d = openDay(onTrackDay(shiftIso(d, 7)));   // one week later, skipping breaks and holidays
    return d;
  }
  function openSessionModal(s) {
    state.editSession = s ? s.session : "";
    const used = state.sessions.map(x => x.number);
    $("sessionModalTitle").textContent = s ? `✏️ Edit ${sessionLabel(s.session)}` : `➕ Add ${T.label} session`;
    $("sessNumber").value = s ? s.number : (used.length ? Math.max(...used) + 1 : 1);
    $("sessNumber").disabled = Boolean(s);
    $("sessTitle").value = s ? s.title : "";
    $("sessAuthor").value = s ? s.author : "";
    $("sessChapter").value = s ? s.chapter || "" : "";
    $("sessPages").value = s ? s.pages || "" : "";
    $("sessDate").value = s && s.date ? s.date : dateForNumber(parseInt($("sessNumber").value, 10) || 1);
    const like = s || state.sessions.slice().sort((a, b) => b.number - a.number)[0] || {};   // new session: same time and place as the last one
    $("sessTime").value = like.time || C.DEFAULT_TIME;
    $("sessLocation").value = like.location || C.DEFAULT_LOCATION;
    $("btnDeleteSession").style.display = s ? "" : "none";
    showClosed();
    showError("sessionError", "");
    openModal("sessionModal");
    $("sessTitle").focus();
  }

  // New session: changing the number moves the date with it; picking another day snaps to the track's day
  $("sessNumber").addEventListener("input", () => {
    if (state.editSession) return;
    const n = parseInt($("sessNumber").value, 10);
    if (n > 0) $("sessDate").value = dateForNumber(n);
    showClosed();
  });
  $("sessDate").addEventListener("change", () => {
    const v = $("sessDate").value;
    if (v && typeof T.weekday === "number" && weekdayOf(v) !== T.weekday && !state.editSession) $("sessDate").value = onTrackDay(v);
    showClosed();
  });

  async function saveSession() {
    const payload = {
      session: state.editSession || "",
      number: state.editSession ? undefined : parseInt($("sessNumber").value, 10) || undefined,
      title: $("sessTitle").value.trim(),
      author: $("sessAuthor").value.trim(),
      chapter: $("sessChapter").value.trim(),
      pages: $("sessPages").value.trim(),
      date: $("sessDate").value,
      time: $("sessTime").value.trim(),
      location: $("sessLocation").value.trim(),
      broadcast: !state.editSession && $("sessBroadcast").checked,
      voteUrl: siteBase()
    };
    if (!payload.title) return showError("sessionError", "Please enter the book title.");
    if (!payload.author) return showError("sessionError", "Please enter the author.");
    if (!payload.date) return showError("sessionError", "Please choose a date.");
    await withButton("btnSaveSession", async () => {
      const res = await adminApi("saveSession", payload);
      closeModal("sessionModal");
      await load(false);
      $("filterSession").value = res.session;
      render();
      let msg = res.created ? `${sessionLabel(res.session)} created.` : `${sessionLabel(res.session)} updated.`;
      if (res.telegram) msg += " " + res.telegram.note;
      toast(msg, res.telegram && !res.telegram.sent);
      sendPoints();
    }, "sessionError");
  }

  async function deleteSession() {
    const s = sessionByKey(state.editSession);
    if (!s) return;
    const n = state.votes.filter(v => v.session === s.session).length;
    if (!confirm(`Delete ${sessionLabel(s.session)} ("${s.title}") and its ${n} replies and attendance?\n\nPoints already given on the e-book portal stay. To take them back, delete the session there too (Admin > Book Club).\n\nYou can restore it later from "Deleted items".`)) return;
    await withButton("btnDeleteSession", async () => {
      await adminApi("deleteSession", { session: s.session });
      closeModal("sessionModal");
      $("filterSession").value = "ALL";
      await load(false);
      toast(`${sessionLabel(s.session)} deleted. Restore it from "Deleted items" if needed.`);
    }, "sessionError");
  }

  // ---------- entries ----------
  function openEdit(id) {
    const v = state.votes.find(x => x.id === id);
    if (!v) { toast("That entry is gone. Refreshing.", true); return load(false); }
    state.editId = id;
    $("editUser").value = v.user;
    $("editEmail").value = v.email || "";
    $("editSession").replaceChildren(...state.sessions.map(s => el("option", { value: s.session, text: `${sessionLabel(s.session)}: ${s.title}` })));
    $("editSession").value = v.session;
    $("editStatus").value = v.status;
    $("editReason").value = v.reason || "";
    $("editComment").value = v.comment || "";
    showError("editError", "");
    openModal("editModal");
  }

  async function saveEdit() {
    const payload = {
      id: state.editId,
      user: $("editUser").value.trim(),
      email: $("editEmail").value.trim(),
      session: $("editSession").value,
      status: $("editStatus").value,
      reason: $("editReason").value.trim(),
      comment: $("editComment").value.trim()
    };
    if (!payload.user) return showError("editError", "Name cannot be empty.");
    if (payload.status === "Can't Attend" && !payload.reason) return showError("editError", "Please add a reason for \"Can't Attend\".");
    await withButton("btnSaveEdit", async () => {
      await adminApi("editVote", payload);
      closeModal("editModal");
      await load(false);
      toast(`Saved changes for ${payload.user}.`);
      sendPoints();
    }, "editError");
  }

  async function deleteVote(id) {
    const v = state.votes.find(x => x.id === id);
    if (!v) return load(false);
    if (!confirm(`Delete the reply from ${v.user} for ${sessionLabel(v.session)}?` + (checkinFor(v) ? "\n\nThey stay marked as Attended and keep the points. To take the points back, press Absent first." : ""))) return;
    try {
      await adminApi("deleteVote", { id });
      toast(`Deleted ${v.user}'s reply. You can restore it from "Deleted items".`);
    } catch (err) {
      toast("Not deleted: " + err.message, true);
    }
    load(false);
  }

  async function restore(b) {
    if (!confirm(`Restore: ${b.reason}?`)) return;
    try {
      const res = await adminApi("restoreBatch", { batch: b.batch });
      toast(`Restored ${res.restored} item${res.restored === 1 ? "" : "s"}` + (res.skipped ? `, skipped ${res.skipped} that already exist or whose session is gone.` : "."));
      await load(false);
      await loadArchive();
      renderView();
      sendPoints();
    } catch (err) { toast("Not restored: " + err.message, true); }
  }

  async function clearHistory() {
    const word = "CLEAR " + TRACK.toUpperCase();
    const typed = prompt(`This removes ALL ${T.label} sessions, replies, check-ins and ratings.\nYou can restore them from "Deleted items".\n\nType ${word} to continue:`);
    if (typed == null) return;
    if (typed.trim() !== word) return toast("Not cleared: the text did not match.", true);
    try {
      const res = await adminApi("clearTrack", { confirm: word });
      $("filterSession").value = "ALL";
      await load(false);
      toast(`Cleared ${res.removed.Sessions} sessions and ${res.removed.Votes} replies. Restore from "Deleted items" if needed.`);
    } catch (err) {
      toast("Not cleared: " + err.message, true);
    }
  }

  // ---------- export ----------
  function download(name, rows) {
    const blob = new Blob(["\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function exportCsv() {
    const key = selectedKey();
    const votes = (key === "ALL" ? state.votes : state.votes.filter(v => v.session === key));
    const keys = key === "ALL" ? state.sessions.map(s => s.session) : [key];
    const rows = votes.map(v => ({ ...v, checkin: checkinFor(v) }))
      .concat(keys.flatMap(walkinsFor).map(c => ({ ...c, walkin: true, status: "Walk-in", checkin: c })))
      .sort((a, b) => (sessionByKey(a.session)?.number || 0) - (sessionByKey(b.session)?.number || 0));
    const out = [["Track", "Session", "Book", "Session date", "Participant", "School email", "ID", "Response", "Reason", "Came", "Check-in method", "Rating", "Feedback comment", "Reply comment", "Last updated"]];
    rows.forEach(v => {
      const s = sessionByKey(v.session) || {};
      const fb = ratingFor(v);
      out.push([T.label, sessionLabel(v.session), s.title || "", s.date || "", v.user, v.email || "", v.memberId || "", v.status, v.reason || "",
                v.checkin ? "Yes" : "No", v.checkin ? v.checkin.method : "", fb ? fb.rating : "", fb ? fb.comment : "", v.comment || "", v.updatedAt || v.createdAt || ""]);
    });
    download(`CamTech_${TRACK}_bookclub_${key === "ALL" ? "all" : sessionLabel(key).replace(/\s+/g, "")}_${state.today}.csv`, out);
  }

  function openReport() {
    const dates = state.sessions.map(s => s.date).filter(Boolean).sort();
    $("repFrom").value = dates[0] || shiftIso(state.today, -120);
    $("repTo").value = state.today;
    showError("reportError", "");
    openModal("reportModal");
  }

  function exportReport(kind) {
    const from = $("repFrom").value, to = $("repTo").value;
    if (!from || !to || from > to) return showError("reportError", "Please choose a valid date range.");
    const inRange = state.sessions.filter(s => s.date && s.date >= from && s.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!inRange.length) return showError("reportError", "No sessions in that date range.");
    const keys = inRange.map(s => s.session);
    if (kind === "sessions") {
      const out = [["Session", "Date", "Book", "Author", "Replies", "Said yes", "Can't", "Not sure", "Came", "Said yes and came", "No-shows", "Walk-ins", "Ratings", "Avg rating"]];
      inRange.forEach(s => {
        const v = state.votes.filter(x => x.session === s.session);
        const yes = v.filter(x => x.status === "I'll Attend");
        const yesCame = yes.filter(checkinFor).length;
        const fb = state.feedback.filter(f => f.session === s.session);
        out.push([sessionLabel(s.session), s.date, s.title, s.author, v.length, yes.length,
          v.filter(x => x.status === "Can't Attend").length, v.filter(x => x.status === "Not Sure Yet").length,
          state.checkins.filter(c => c.session === s.session).length, yesCame,
          sessionHappened(s) ? yes.length - yesCame : "", walkinsFor(s.session).length,
          fb.length, fb.length ? (fb.reduce((a, f) => a + f.rating, 0) / fb.length).toFixed(2) : ""]);
      });
      const allCame = state.checkins.filter(c => keys.includes(c.session)).length;
      out.push([], ["Total", `${from} to ${to}`, `${inRange.length} sessions`, "", "", "", "", "", allCame]);
      download(`CamTech_${TRACK}_sessions_${from}_to_${to}.csv`, out);
    } else {
      const saved = { votes: state.votes, checkins: state.checkins, feedback: state.feedback };
      state.votes = saved.votes.filter(x => keys.includes(x.session));
      state.checkins = saved.checkins.filter(x => keys.includes(x.session));
      state.feedback = saved.feedback.filter(x => keys.includes(x.session));
      const members = memberRows().sort((a, b) => b.cameN - a.cameN || a.name.localeCompare(b.name));
      Object.assign(state, saved);
      const out = [["Member", "School email", "ID", "Replies", "Said yes", "Came", "No-shows", "Show-up rate", "Avg rating given", "Last session"]];
      members.forEach(m => out.push([m.name, m.email, m.memberId, m.repliedN, m.yesN, m.cameN, m.noShowN,
        m.rate == null ? "" : Math.round(m.rate * 100) + "%", m.avg == null ? "" : m.avg.toFixed(1), m.last]));
      download(`CamTech_${TRACK}_members_${from}_to_${to}.csv`, out);
    }
    closeModal("reportModal");
  }

  // ---------- small ui helpers ----------
  function copyLink(btn, url) {
    const done = () => { const o = btn.textContent; btn.textContent = "✅ Copied!"; setTimeout(() => { btn.textContent = o; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt("Copy this link:", url));
    else prompt("Copy this link:", url);
  }

  async function withButton(btnId, fn, errorBoxId) {
    const btn = $(btnId);
    btn.disabled = true;
    showError(errorBoxId, "");
    try { await fn(); }
    catch (err) { if (err.code !== "unauthorized" && err.code !== "locked") showError(errorBoxId, err.message); }
    finally { btn.disabled = false; }
  }
  function showError(id, msg) { const b = $(id); b.textContent = msg; b.style.display = msg ? "block" : "none"; }
  function openModal(id) { $(id).style.display = "flex"; }
  function closeModal(id) { $(id).style.display = "none"; }
  function anyModalOpen() { return ["editModal", "sessionModal", "loginModal", "qrModal", "reportModal", "personModal"].some(id => $(id).style.display === "flex"); }
  let toastTimer;
  function toast(msg, isError) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    t.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = "none"; }, 4500);
  }
})();
