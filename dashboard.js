// Organiser dashboard for both tracks: dashboard.html?track=student or ?track=staff
(function () {
  const { C, api, el, formatDate, todayIso, sessionLabel, readingText, csvCell, getStored, setStored } = window.BC;
  const TRACK = BC.getTrack();
  const T = C.TRACKS[TRACK];
  const KEY_NAME = "bookclub_admin_key";

  const state = { sessions: [], votes: [], feedback: [], active: "", loaded: false, busy: false, editId: "", editSession: "" };
  let adminKey = getStored(KEY_NAME);
  let inflight = null;   // the refresh currently running, if any
  const $ = id => document.getElementById(id);

  // ---------- setup ----------
  BC.applyTheme(TRACK);
  document.title = `CamTech Library System - ${T.label} Dashboard`;
  $("navTitle").textContent = `${T.label} Console`;
  $("trackBadge").textContent = `${T.icon} ${T.label} Track`;
  $("pageTitle").textContent = `${T.label} Attendance`;
  $("copyVoteLinkBtn").textContent = `🔗 Copy ${T.label} Vote Link`;
  document.querySelectorAll(".dash-switch-link").forEach(a => a.classList.toggle("active", a.dataset.track === TRACK));

  $("loginForm").addEventListener("submit", onLogin);
  $("btnLogout").addEventListener("click", logout);
  $("filterSession").addEventListener("change", render);
  $("btnAddSession").addEventListener("click", () => openSessionModal(null));
  $("btnEditSession").addEventListener("click", () => {
    const s = selectedOrActive();
    if (s) openSessionModal(s); else openSessionModal(null);
  });
  $("btnSaveSession").addEventListener("click", saveSession);
  $("btnDeleteSession").addEventListener("click", deleteSession);
  $("btnSaveEdit").addEventListener("click", saveEdit);
  $("btnRefresh").addEventListener("click", () => load(false));
  $("btnCsv").addEventListener("click", exportCsv);
  $("btnClear").addEventListener("click", clearHistory);
  $("copyVoteLinkBtn").addEventListener("click", copyVoteLink);
  $("totalPages").addEventListener("input", calcPages);
  $("totalMembers").addEventListener("input", calcPages);
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => closeModal(b.dataset.close)));

  if (adminKey) {
    hideModal("loginModal");
    load(false);
  } else {
    showLogin();
  }

  setInterval(() => {
    if (!adminKey || document.hidden || anyModalOpen() || state.busy) return;
    load(true);
  }, C.REFRESH_MS);

  // ---------- login ----------
  function showLogin(message) {
    $("loginModal").style.display = "flex";
    showError("loginError", message || "");
    $("adminKey").focus();
  }

  async function onLogin(e) {
    e.preventDefault();
    const key = $("adminKey").value;
    if (!key) return;
    $("btnLogin").disabled = true;
    try {
      await api("login", { key });
      adminKey = key;
      setStored(KEY_NAME, key, $("rememberKey").checked);
      $("adminKey").value = "";
      hideModal("loginModal");
      load(false);
    } catch (err) {
      showError("loginError", err.message);
    } finally {
      $("btnLogin").disabled = false;
    }
  }

  function logout() {
    adminKey = "";
    setStored(KEY_NAME, "");
    state.votes = []; state.feedback = []; state.sessions = [];
    render();
    showLogin();
  }

  // Every organiser call goes through here, so a wrong or changed password sends you back to login.
  async function adminApi(action, data) {
    try {
      return await api(action, Object.assign({ key: adminKey, track: TRACK }, data || {}));
    } catch (err) {
      if (err.code === "unauthorized" || err.code === "locked") {
        adminKey = "";
        setStored(KEY_NAME, "");
        closeAllModals();
        showLogin(err.message);
      }
      throw err;
    }
  }

  // ---------- data ----------
  async function load(silent) {
    if (inflight) {
      if (silent) return;
      await inflight.catch(() => {});   // let the background refresh finish, then load fresh data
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
      state.active = data.activeSession || "";
      state.loaded = true;
      fillSessionFilter();
      render();
      $("syncStatus").textContent = `Last updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · auto refresh every ${Math.round(C.REFRESH_MS / 1000)}s`;
    } catch (err) {
      if (err.code === "unauthorized" || err.code === "locked") return;
      if (!silent || !state.loaded) tableMessage("Could not load data: " + err.message, true);
      $("syncStatus").textContent = "Sync failed: " + err.message;
    } finally {
      state.busy = false;
    }
  }

  function sessionByKey(key) { return state.sessions.find(s => s.session === key) || null; }

  function selectedKey() { return $("filterSession").value || "ALL"; }

  function selectedOrActive() {
    const k = selectedKey();
    return sessionByKey(k === "ALL" ? state.active : k);
  }

  function fillSessionFilter() {
    const select = $("filterSession");
    const prev = select.value;
    select.replaceChildren(el("option", { value: "ALL", text: `All ${T.label} sessions` }));
    state.sessions.forEach(s => select.appendChild(el("option", {
      value: s.session, text: sessionLabel(s.session) + (s.session === state.active ? " (Current)" : "")
    })));
    const keys = state.sessions.map(s => s.session);
    if (prev && (prev === "ALL" || keys.includes(prev))) select.value = prev;
    else select.value = state.active || "ALL";
  }

  // ---------- render ----------
  function render() {
    const key = selectedKey();
    const rows = key === "ALL" ? state.votes : state.votes.filter(v => v.session === key);
    renderSideCard();
    renderTable(rows);
    renderMetrics(key, rows);
  }

  function renderSideCard() {
    const s = selectedOrActive();
    $("sideCardLabel").textContent = selectedKey() === "ALL" ? "Current session" : "Selected session";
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
    $("sideCardDate").textContent = formatDate(s.date) || "Date not set";
    $("sideCardTime").textContent = s.time || C.DEFAULT_TIME;
    $("sideCardLocation").textContent = s.location || C.DEFAULT_LOCATION;
  }

  function ratingFor(vote) {
    const f = state.feedback.find(x => x.session === vote.session && x.userKey === vote.userKey);
    return f ? f.rating : 0;
  }

  function renderTable(rows) {
    const body = $("attendanceTable");
    if (!rows.length) {
      tableMessage(state.sessions.length
        ? `No replies yet for this selection.`
        : `No ${T.label} sessions yet. Click "Add Session" to start Session 1.`);
      return;
    }
    const sorted = rows.slice().sort((a, b) =>
      (sessionByKey(b.session)?.number || 0) - (sessionByKey(a.session)?.number || 0) ||
      String(a.user).localeCompare(String(b.user)));
    body.replaceChildren(...sorted.map(v => {
      const rating = ratingFor(v);
      let badge = "badge-none";
      if (v.status === "I'll Attend") badge = "badge-attend";
      else if (v.status === "Can't Attend") badge = "badge-cant";
      else if (v.status === "Not Sure Yet") badge = "badge-unsure";
      return el("tr", null,
        el("td", null, el("strong", { text: v.user }), v.telegram ? el("span", { class: "tg-tag", title: "Checked through Telegram", text: "TG" }) : null),
        el("td", { class: "cell-muted", text: sessionLabel(v.session) }),
        el("td", null, el("span", { class: "badge " + badge, text: v.status })),
        el("td", { class: "cell-reason", text: v.reason || "—" }),
        el("td", { text: rating ? rating + " ⭐" : "—" }),
        el("td", { class: "cell-comment", text: v.comment || "—" }),
        el("td", null, el("div", { class: "btn-btn-group" },
          el("button", { type: "button", class: "btn-edit", text: "Edit", onclick: () => openEdit(v.id) }),
          el("button", { type: "button", class: "btn-delete", text: "Delete", onclick: () => deleteVote(v.id) })
        ))
      );
    }));
  }

  function tableMessage(text, isError) {
    $("attendanceTable").replaceChildren(el("tr", null,
      el("td", { colSpan: 7, class: "table-msg" + (isError ? " error" : ""), text })));
  }

  function renderMetrics(key, rows) {
    // In "All sessions" view the banner and splitter follow the current session.
    const focusKey = key === "ALL" ? state.active : key;
    const focusRows = key === "ALL" ? state.votes.filter(v => v.session === focusKey) : rows;
    const count = status => rows.filter(v => v.status === status).length;
    $("countAttend").textContent = count("I'll Attend");
    $("countCant").textContent = count("Can't Attend");
    $("countUnsure").textContent = count("Not Sure Yet");
    $("countTotal").textContent = rows.length;

    const fb = key === "ALL" ? state.feedback : state.feedback.filter(f => f.session === key);
    if (fb.length) {
      const avg = fb.reduce((a, f) => a + f.rating, 0) / fb.length;
      $("avgRating").textContent = avg.toFixed(1);
      $("ratingCount").textContent = `${fb.length} rating${fb.length === 1 ? "" : "s"}`;
    } else {
      $("avgRating").textContent = "—";
      $("ratingCount").textContent = "no ratings yet";
    }

    const attend = focusRows.filter(v => v.status === "I'll Attend").length;
    $("totalMembers").value = attend;
    calcPages();
    renderBanner(focusKey, focusRows);
  }

  function renderBanner(key, rows) {
    const banner = $("statusBanner");
    const text = $("statusBannerText");
    const pct = $("statusPercentage");
    const name = key ? sessionLabel(key) : "";
    pct.textContent = "";

    if (!key) {
      banner.className = "status-alert-banner banner-neutral";
      text.textContent = `ℹ️ ${T.label}: no sessions yet. Click "Add Session" to create Session 1.`;
      return;
    }
    const total = rows.length;
    const attend = rows.filter(v => v.status === "I'll Attend").length;
    const unsure = rows.filter(v => v.status === "Not Sure Yet").length;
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

  // ---------- sessions ----------
  function openSessionModal(s) {
    state.editSession = s ? s.session : "";
    const used = state.sessions.map(x => x.number);
    const next = used.length ? Math.max(...used) + 1 : 1;
    $("sessionModalTitle").textContent = s ? `✏️ Edit ${sessionLabel(s.session)}` : `➕ Add ${T.label} session`;
    $("sessNumber").value = s ? s.number : next;
    $("sessNumber").disabled = Boolean(s);
    $("sessTitle").value = s ? s.title : "";
    $("sessAuthor").value = s ? s.author : "";
    $("sessChapter").value = s ? s.chapter || "" : "";
    $("sessPages").value = s ? s.pages || "" : "";
    $("sessDate").value = s && s.date ? s.date : todayIso();
    $("sessTime").value = s ? s.time || C.DEFAULT_TIME : C.DEFAULT_TIME;
    $("sessLocation").value = s ? s.location || C.DEFAULT_LOCATION : C.DEFAULT_LOCATION;
    $("broadcastRow").style.display = s ? "none" : "flex";
    $("btnDeleteSession").style.display = s ? "" : "none";
    showError("sessionError", "");
    openModal("sessionModal");
    $("sessTitle").focus();
  }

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
      voteUrl: voteUrl()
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
    }, "sessionError");
  }

  async function deleteSession() {
    const s = sessionByKey(state.editSession);
    if (!s) return;
    const n = state.votes.filter(v => v.session === s.session).length;
    if (!confirm(`Delete ${sessionLabel(s.session)} ("${s.title}") and its ${n} replies?\n\nA copy is kept in the Archive sheet.`)) return;
    await withButton("btnDeleteSession", async () => {
      await adminApi("deleteSession", { session: s.session });
      closeModal("sessionModal");
      $("filterSession").value = "ALL";
      await load(false);
      toast(`${sessionLabel(s.session)} deleted. A copy is in the Archive sheet.`);
    }, "sessionError");
  }

  // ---------- entries ----------
  function openEdit(id) {
    const v = state.votes.find(x => x.id === id);
    if (!v) return toast("That entry is gone. Refreshing.", true), load(false);
    state.editId = id;
    $("editUser").value = v.user;
    const sel = $("editSession");
    sel.replaceChildren(...state.sessions.map(s => el("option", { value: s.session, text: `${sessionLabel(s.session)}: ${s.title}` })));
    sel.value = v.session;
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
    }, "editError");
  }

  async function deleteVote(id) {
    const v = state.votes.find(x => x.id === id);
    if (!v) return load(false);
    if (!confirm(`Delete the reply from ${v.user} for ${sessionLabel(v.session)}?`)) return;
    try {
      await adminApi("deleteVote", { id });
      toast(`Deleted ${v.user}'s reply.`);
    } catch (err) {
      toast("Not deleted: " + err.message, true);
    }
    load(false);
  }

  async function clearHistory() {
    const word = "CLEAR " + TRACK.toUpperCase();
    const typed = prompt(`This removes ALL ${T.label} sessions, replies and ratings.\nA copy is kept in the Archive sheet.\n\nType ${word} to continue:`);
    if (typed == null) return;
    if (typed.trim() !== word) return toast("Not cleared: the text did not match.", true);
    try {
      const res = await adminApi("clearTrack", { confirm: word });
      $("filterSession").value = "ALL";
      await load(false);
      toast(`Cleared ${res.removed.Sessions} sessions and ${res.removed.Votes} replies. Copies are in the Archive sheet.`);
    } catch (err) {
      toast("Not cleared: " + err.message, true);
    }
  }

  // ---------- export / link ----------
  function exportCsv() {
    const key = selectedKey();
    const rows = (key === "ALL" ? state.votes : state.votes.filter(v => v.session === key)).slice()
      .sort((a, b) => (sessionByKey(a.session)?.number || 0) - (sessionByKey(b.session)?.number || 0));
    const header = ["Track", "Session", "Book", "Session date", "Participant", "Response", "Reason", "Rating for this session", "Comment", "Last updated"];
    const lines = [header.map(csvCell).join(",")];
    rows.forEach(v => {
      const s = sessionByKey(v.session) || {};
      lines.push([T.label, sessionLabel(v.session), s.title || "", s.date || "", v.user, v.status, v.reason || "",
                  ratingFor(v) || "", v.comment || "", v.updatedAt || ""].map(csvCell).join(","));
    });
    // The BOM lets Excel show Khmer names correctly.
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `CamTech_${TRACK}_bookclub_${key === "ALL" ? "all" : sessionLabel(key).replace(/\s+/g, "")}_${todayIso()}.csv` });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function voteUrl() {
    const base = location.href.split(/[?#]/)[0];
    return base.substring(0, base.lastIndexOf("/") + 1) + "?track=" + TRACK;
  }

  function copyVoteLink() {
    const url = voteUrl();
    const btn = $("copyVoteLinkBtn");
    const done = () => { const o = btn.textContent; btn.textContent = "✅ Link copied!"; setTimeout(() => { btn.textContent = o; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt("Copy this voting link:", url));
    else prompt("Copy this voting link:", url);
  }

  // ---------- ui helpers ----------
  async function withButton(btnId, fn, errorBoxId) {
    const btn = $(btnId);
    btn.disabled = true;
    showError(errorBoxId, "");
    try { await fn(); }
    catch (err) {
      if (err.code !== "unauthorized" && err.code !== "locked") showError(errorBoxId, err.message);
    }
    finally { btn.disabled = false; }
  }
  function showError(id, msg) { const b = $(id); b.textContent = msg; b.style.display = msg ? "block" : "none"; }
  function openModal(id) { $(id).style.display = "flex"; }
  function closeModal(id) { $(id).style.display = "none"; }
  function hideModal(id) { $(id).style.display = "none"; }
  function closeAllModals() { ["editModal", "sessionModal"].forEach(closeModal); }
  function anyModalOpen() { return ["editModal", "sessionModal", "loginModal"].some(id => $(id).style.display === "flex"); }
  let toastTimer;
  function toast(msg, isError) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    t.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = "none"; }, 4000);
  }
})();
