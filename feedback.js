// Feedback page: feedback.html?track=student (optionally &session=Student%20-%20Session%203)
(function () {
  const { api, el, sessionLabel } = window.BC;
  const { TRACK, $, header, identity, rememberMe, showSessionCard, showMsg, showLoadError, closeTelegramSoon } = window.PUB;

  let past = [];
  let loaded = false;
  let rating = "";
  let sending = false;
  const wanted = new URLSearchParams(location.search).get("session") || "";

  $("backLink").href = "index.html?track=" + TRACK;
  $("sessionSelect").addEventListener("change", () => { const s = current(); if (s) showSessionCard(s); });
  $("btnSend").addEventListener("click", send);
  document.addEventListener("langchange", () => { I18N.apply(); header("fbHeading"); drawRatings(); fill(); });

  I18N.apply();
  header("fbHeading");
  drawRatings();
  load();

  function drawRatings() {
    const box = $("ratingOptions");
    box.replaceChildren(...["5", "4", "3", "2", "1"].map(r => el("button", {
      type: "button", class: "btn-rating" + (r === rating ? " selected" : ""), role: "radio",
      "aria-checked": r === rating ? "true" : "false", text: I18N.t("r" + r),
      onclick: () => { rating = r; drawRatings(); }
    })));
  }

  async function load() {
    $("loadError").style.display = "none";
    try {
      const data = await api("getPublic", { track: TRACK });
      // Sessions that have happened (today or earlier), most recent first.
      past = (data.sessions || []).filter(s => s.date && s.date <= data.today)
        .sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);
      loaded = true;
      fill();
    } catch (err) {
      showLoadError(err, load);
    }
  }

  function fill() {
    if (!loaded) return;
    const select = $("sessionSelect");
    const prev = select.value || wanted;
    select.replaceChildren();
    if (!past.length) {
      select.appendChild(el("option", { value: "", text: I18N.t("fbNone") }));
      select.disabled = true;
      $("btnSend").disabled = true;
      $("bookTitle").textContent = I18N.t("fbNone");
      return;
    }
    past.forEach(s => select.appendChild(el("option", { value: s.session, text: `${sessionLabel(s.session)}: ${s.title}` })));
    select.value = past.some(s => s.session === prev) ? prev : past[0].session;
    select.disabled = false;
    $("btnSend").disabled = false;
    showSessionCard(current());
  }

  function current() { return past.find(s => s.session === $("sessionSelect").value) || null; }

  async function send() {
    if (sending) return;
    const box = $("statusAlert");
    const s = current();
    const who = identity();
    if (!s) return;
    if (!who.user) { $("userName").focus(); return showMsg(box, "error", I18N.t("needName")); }
    if (!rating) return showMsg(box, "error", I18N.t("fbNeedRating"));
    sending = true;
    $("btnSend").disabled = true;
    showMsg(box, "info", I18N.t("sending"));
    try {
      await api("feedback", Object.assign(who, { track: TRACK, session: s.session, rating, comment: $("userComment").value.trim() }));
      rememberMe();
      showMsg(box, "success", I18N.t("fbThanks", { name: who.user, session: sessionLabel(s.session) }));
      closeTelegramSoon();
    } catch (err) {
      showMsg(box, "error", I18N.t("notSaved") + err.message);
    } finally {
      sending = false;
      $("btnSend").disabled = false;
    }
  }
})();
