// Shared setup for the public pages: vote (index.html), feedback.html, checkin.html.
(function () {
  const { C, trackText, formatDate, readingText, getStored, setStored } = window.BC;
  const TRACK = BC.getTrack();
  const T = C.TRACKS[TRACK];
  const $ = id => document.getElementById(id);
  const tg = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData ? window.Telegram.WebApp : null;

  BC.applyTheme(TRACK);
  if ($("langSlot")) I18N.mountToggle($("langSlot"));

  function header(headingKey) {
    const label = trackText(TRACK, "label");
    $("pageHeading").textContent = headingKey ? I18N.t(headingKey) : I18N.t("heading", { track: label });
    $("sectionPill").textContent = `${T.icon} ${trackText(TRACK, "section")}`;
    if ($("nameLabel")) $("nameLabel").textContent = I18N.lang === "km" ? I18N.t("fullName") : T.nameLabel;
    if ($("userName")) $("userName").placeholder = T.namePlaceholder;
    document.title = `CamTech Book Club - ${label}`;
  }

  // Fill name and email from Telegram or from the last visit.
  if (tg) {
    tg.ready();
    tg.expand();
    const u = tg.initDataUnsafe && tg.initDataUnsafe.user;
    const full = u ? `${u.first_name || ""} ${u.last_name || ""}`.trim() : "";
    if (full && $("userName")) $("userName").value = full;
  }
  if ($("userName") && !$("userName").value) $("userName").value = getStored("bookclub_name");
  if ($("userEmail")) $("userEmail").value = getStored("bookclub_email");

  function rememberMe() {
    if ($("userName")) setStored("bookclub_name", $("userName").value.trim(), true);
    if ($("userEmail")) setStored("bookclub_email", $("userEmail").value.trim(), true);
  }

  // "sok.dara" -> "sok.dara@camtech.edu.kh"
  function schoolEmail() {
    const e = $("userEmail") ? $("userEmail").value.trim().toLowerCase() : "";
    return e && !e.includes("@") ? e + "@camtech.edu.kh" : e;
  }

  function identity() {
    return {
      user: $("userName") ? $("userName").value.trim() : "",
      email: schoolEmail(),
      tgInitData: tg ? tg.initData : ""
    };
  }

  function showSessionCard(s) {
    $("bookTitle").textContent = s.title;
    $("bookAuthor").textContent = s.author ? `${I18N.t("by")} ${s.author}` : "";
    const reading = readingText(s);
    $("readingRow").hidden = !reading;
    $("readingText").textContent = reading;
    const date = formatDate(s.date);
    $("dateRow").hidden = !date;
    $("sessionDate").textContent = date;
    $("sessionTime").textContent = s.time || C.DEFAULT_TIME;
    $("sessionLocation").textContent = s.location || C.DEFAULT_LOCATION;
  }

  function showMsg(box, kind, text) {
    box.className = "status-msg status-" + kind;
    box.textContent = text;
    box.style.display = "block";
  }

  function showLoadError(err, retry) {
    $("bookTitle").textContent = I18N.t("couldNotLoad");
    $("bookAuthor").textContent = "";
    const box = $("loadError");
    box.replaceChildren(
      document.createTextNode(err.message),
      BC.el("br"),
      BC.el("button", { type: "button", class: "btn-retry", text: I18N.t("tryAgain"), onclick: retry })
    );
    box.style.display = "block";
  }

  function closeTelegramSoon() { if (tg) setTimeout(() => tg.close(), 2500); }

  window.PUB = { TRACK, T, $, tg, header, identity, rememberMe, showSessionCard, showMsg, showLoadError, closeTelegramSoon };
})();
