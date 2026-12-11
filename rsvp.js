// RSVP page for both tracks: index.html?track=student or index.html?track=staff
(function () {
  const { C, api, el, formatDate, sessionLabel, readingText, getStored, setStored } = window.BC;
  const TRACK = BC.getTrack();
  const T = C.TRACKS[TRACK];
  const NAME_KEY = "bookclub_name";

  let sessions = [];
  let sending = false;

  const $ = id => document.getElementById(id);
  const tg = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData ? window.Telegram.WebApp : null;

  // ---------- setup ----------
  BC.applyTheme(TRACK);
  document.title = `CamTech Book Club - ${T.label} RSVP`;
  $("pageHeading").textContent = `${T.label} & Discussion`;
  $("sectionPill").textContent = `${T.icon} ${T.section}`;
  $("nameLabel").textContent = T.nameLabel;
  $("userName").placeholder = T.namePlaceholder;

  if (tg) {
    tg.ready();
    tg.expand();
    const u = tg.initDataUnsafe && tg.initDataUnsafe.user;
    const full = u ? `${u.first_name || ""} ${u.last_name || ""}`.trim() : "";
    if (full) $("userName").value = full;
  }
  if (!$("userName").value) $("userName").value = getStored(NAME_KEY);

  document.querySelectorAll(".btn-vote[data-status]").forEach(b =>
    b.addEventListener("click", () => submit(b.dataset.status)));
  $("btnCant").addEventListener("click", () => {
    const box = $("cantReasonBox");
    box.style.display = box.style.display === "flex" ? "none" : "flex";
    if (box.style.display === "flex") $("cantReason").focus();
  });
  $("sessionSelect").addEventListener("change", showSession);

  load();

  // ---------- loading ----------
  async function load() {
    hideMsg($("loadError"));
    try {
      const data = await api("getPublic", { track: TRACK });
      sessions = data.sessions || [];
      fillSessions(data.activeSession);
    } catch (err) {
      $("bookTitle").textContent = "Could not load sessions";
      $("bookAuthor").textContent = "";
      const box = $("loadError");
      box.replaceChildren(
        document.createTextNode(err.message),
        el("br"),
        el("button", { type: "button", class: "btn-retry", text: "Try again", onclick: load })
      );
      box.style.display = "block";
    }
  }

  function fillSessions(active) {
    const select = $("sessionSelect");
    select.replaceChildren();
    if (!sessions.length) {
      select.appendChild(el("option", { value: "", text: `No ${T.label} sessions yet` }));
      select.disabled = true;
      setButtons(false);
      $("bookTitle").textContent = "No active session yet";
      $("bookAuthor").textContent = "Please check back after the organiser creates Session 1.";
      $("feedbackBox").style.display = "none";
      return;
    }
    sessions.forEach(s => {
      const label = sessionLabel(s.session) + (s.session === active ? " (Current)" : "");
      select.appendChild(el("option", { value: s.session, text: label }));
    });
    select.value = active || sessions[0].session;
    select.disabled = false;
    setButtons(true);
    showSession();
  }

  function current() {
    return sessions.find(s => s.session === $("sessionSelect").value) || null;
  }

  function showSession() {
    const s = current();
    if (!s) return;
    $("bookTitle").textContent = s.title;
    $("bookAuthor").textContent = s.author ? "by " + s.author : "";
    const reading = readingText(s);
    $("readingRow").hidden = !reading;
    $("readingText").textContent = reading;
    const date = formatDate(s.date);
    $("dateRow").hidden = !date;
    $("sessionDate").textContent = date;
    $("sessionTime").textContent = s.time || C.DEFAULT_TIME;
    $("sessionLocation").textContent = s.location || C.DEFAULT_LOCATION;
    fillRatingChoices(s);
  }

  // Only earlier sessions can be rated, and the rating is saved against that session.
  function fillRatingChoices(s) {
    const earlier = sessions.filter(x => x.number < s.number);
    const select = $("ratedSession");
    select.replaceChildren();
    if (!earlier.length) {
      $("ratingRow").style.display = "none";
      $("ratingHint").textContent = "Ratings open after the first session.";
      return;
    }
    $("ratingRow").style.display = "";
    $("ratingHint").textContent = "Pick an earlier session, then give it a rating.";
    earlier.forEach(x => select.appendChild(el("option", {
      value: x.session, text: `${sessionLabel(x.session)}: ${x.title}`
    })));
  }

  // ---------- submit ----------
  async function submit(status) {
    if (sending) return;
    const alertBox = $("statusAlert");
    const s = current();
    const user = $("userName").value.trim();
    const reason = $("cantReason").value.trim();
    const rating = $("userRating").value;

    if (!s) return showMsg(alertBox, "error", "No session is open yet.");
    if (!user) { $("userName").focus(); return showMsg(alertBox, "error", "Please enter your full name first."); }
    if (status === "Can't Attend" && !reason) { $("cantReason").focus(); return showMsg(alertBox, "error", "Please tell us why you can't come."); }

    sending = true;
    setButtons(false);
    showMsg(alertBox, "info", "Sending your answer...");

    try {
      const res = await api("vote", {
        track: TRACK,
        session: s.session,
        user,
        status,
        reason: status === "Can't Attend" ? reason : "",
        comment: $("userComment").value.trim(),
        rating,
        ratedSession: rating ? $("ratedSession").value : "",
        tgInitData: tg ? tg.initData : ""
      });
      setStored(NAME_KEY, user, true);
      let msg = res.updated
        ? `✅ Updated, ${user}. Your answer for ${sessionLabel(s.session)} is now "${status}".`
        : `✅ Thank you, ${user}! Saved for ${sessionLabel(s.session)}: "${status}".`;
      if (res.ratedSession) msg += ` Rating saved for ${sessionLabel(res.ratedSession)}.`;
      showMsg(alertBox, "success", msg);
      $("cantReasonBox").style.display = "none";
      $("userRating").value = "";
      if (tg) setTimeout(() => tg.close(), 2000);
    } catch (err) {
      showMsg(alertBox, "error", "Not saved: " + err.message);
    } finally {
      sending = false;
      setButtons(true);
    }
  }

  // ---------- ui helpers ----------
  function setButtons(on) {
    document.querySelectorAll(".btn-vote").forEach(b => { b.disabled = !on; });
  }
  function showMsg(box, kind, text) {
    box.className = "status-msg status-" + kind;
    box.textContent = text;
    box.style.display = "block";
  }
  function hideMsg(box) { box.style.display = "none"; }
})();
