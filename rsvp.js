// Vote page for both tracks: index.html?track=student or index.html?track=staff
(function () {
  const { api, el, sessionLabel } = window.BC;
  const { TRACK, $, header, identity, rememberMe, showSessionCard, showMsg, showLoadError, closeTelegramSoon } = window.PUB;

  let open = [];      // sessions people can still vote for
  let active = "";
  let sending = false;
  let loaded = false;

  function refreshText() {
    I18N.apply();
    header();
    fillSessions();
  }
  document.addEventListener("langchange", refreshText);

  document.querySelectorAll(".btn-vote[data-status]").forEach(b =>
    b.addEventListener("click", () => submit(b.dataset.status)));
  $("btnCant").addEventListener("click", () => {
    const box = $("cantReasonBox");
    box.style.display = box.style.display === "flex" ? "none" : "flex";
    if (box.style.display === "flex") $("cantReason").focus();
  });
  $("sessionSelect").addEventListener("change", () => { const s = current(); if (s) showSessionCard(s); });
  $("rateLink").href = "feedback.html?track=" + TRACK;

  I18N.apply();
  header();
  load();

  async function load() {
    $("loadError").style.display = "none";
    try {
      const data = await api("getPublic", { track: TRACK });
      // Only sessions that have not happened yet are open for votes, soonest first.
      open = (data.sessions || []).filter(s => !s.date || s.date >= data.today)
        .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.number - b.number);
      active = data.activeSession;
      loaded = true;
      fillSessions();
    } catch (err) {
      showLoadError(err, load);
    }
  }

  function fillSessions() {
    if (!loaded) return;
    const select = $("sessionSelect");
    const prev = select.value;
    select.replaceChildren();
    if (!open.length) {
      select.appendChild(el("option", { value: "", text: I18N.t("noSessions") }));
      select.disabled = true;
      setButtons(false);
      if ($("loadError").style.display !== "block") {
        $("bookTitle").textContent = I18N.t("noSessions");
        $("bookAuthor").textContent = I18N.t("noSessionsHint");
      }
      return;
    }
    open.forEach(s => select.appendChild(el("option", {
      value: s.session,
      text: sessionLabel(s.session) + (s.session === active ? ` (${I18N.t("current")})` : "")
    })));
    select.value = open.some(s => s.session === prev) ? prev : (open.some(s => s.session === active) ? active : open[0].session);
    select.disabled = false;
    setButtons(true);
    showSessionCard(current());
  }

  function current() { return open.find(s => s.session === $("sessionSelect").value) || null; }

  async function submit(status) {
    if (sending) return;
    const box = $("statusAlert");
    const s = current();
    const who = identity();
    const reason = $("cantReason").value.trim();
    if (!s) return showMsg(box, "error", I18N.t("noSession"));
    if (!who.user) { $("userName").focus(); return showMsg(box, "error", I18N.t("needName")); }
    if (!/^[^@\s]+@camtech\.edu\.kh$/.test(who.email)) { $("userEmail").focus(); return showMsg(box, "error", I18N.t("needEmail")); }
    if (status === "Can't Attend" && !reason) { $("cantReason").focus(); return showMsg(box, "error", I18N.t("needReason")); }

    sending = true;
    setButtons(false);
    showMsg(box, "info", I18N.t("sending"));
    try {
      const res = await api("vote", Object.assign(who, {
        track: TRACK, session: s.session, status,
        reason: status === "Can't Attend" ? reason : "",
        comment: $("userComment").value.trim()
      }));
      rememberMe();
      const vars = { name: who.user, session: sessionLabel(s.session), status: I18N.statusText(status) };
      showMsg(box, "success", I18N.t(res.updated ? "savedUpdate" : "savedNew", vars));
      $("cantReasonBox").style.display = "none";
      closeTelegramSoon();
    } catch (err) {
      showMsg(box, "error", I18N.t("notSaved") + err.message);
    } finally {
      sending = false;
      setButtons(true);
    }
  }

  function setButtons(on) { document.querySelectorAll(".btn-vote").forEach(b => { b.disabled = !on; }); }
})();
