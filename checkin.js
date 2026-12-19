// Check-in page, opened from the QR code on the dashboard:
// checkin.html?track=student&session=Student%20-%20Session%203&code=123456
(function () {
  const { api, sessionLabel } = window.BC;
  const { TRACK, $, header, identity, rememberMe, showSessionCard, showMsg, showLoadError } = window.PUB;

  const params = new URLSearchParams(location.search);
  const wanted = params.get("session") || "";
  const code = (params.get("code") || "").replace(/\D/g, "");
  let session = null;
  let sending = false;

  if (code) { $("checkinCode").value = code; $("codeGroup").hidden = true; }
  $("btnCheckin").addEventListener("click", checkIn);
  document.addEventListener("langchange", () => { I18N.apply(); header("ciHeading"); });

  I18N.apply();
  header("ciHeading");
  load();

  async function load() {
    $("loadError").style.display = "none";
    try {
      const data = await api("getPublic", { track: TRACK });
      session = (data.sessions || []).find(s => s.session === wanted) || null;
      if (!session) {
        $("bookTitle").textContent = I18N.t("ciNoSession");
        return;
      }
      showSessionCard(session);
      $("btnCheckin").disabled = false;
    } catch (err) {
      showLoadError(err, load);
    }
  }

  async function checkIn() {
    if (sending || !session) return;
    const box = $("statusAlert");
    const who = identity();
    const c = $("checkinCode").value.replace(/\D/g, "");
    if (!who.user) { $("userName").focus(); return showMsg(box, "error", I18N.t("needName")); }
    if (!c) { $("codeGroup").hidden = false; $("checkinCode").focus(); return showMsg(box, "error", I18N.t("ciNeedCode")); }
    sending = true;
    $("btnCheckin").disabled = true;
    showMsg(box, "info", I18N.t("sending"));
    try {
      const res = await api("checkIn", Object.assign(who, { track: TRACK, session: session.session, code: c }));
      rememberMe();
      showMsg(box, "success", I18N.t(res.already ? "ciAlready" : "ciDone", { name: who.user, session: sessionLabel(session.session) }));
    } catch (err) {
      $("codeGroup").hidden = false;
      showMsg(box, "error", I18N.t("notSaved") + err.message);
    } finally {
      sending = false;
      $("btnCheckin").disabled = false;
    }
  }
})();
