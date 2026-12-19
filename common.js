// Shared helpers for the RSVP page and the dashboard.
(function () {
  const C = window.BOOKCLUB_CONFIG;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  class ApiError extends Error {
    constructor(message, code) { super(message); this.code = code || "error"; }
  }

  function getTrack() {
    const t = (new URLSearchParams(location.search).get("track") || C.DEFAULT_TRACK).toLowerCase();
    return C.TRACKS[t] ? t : C.DEFAULT_TRACK;
  }

  function applyTheme(track) {
    const c = C.TRACKS[track].colors;
    const s = document.documentElement.style;
    s.setProperty("--track-primary", c.primary);
    s.setProperty("--track-primary-hover", c.hover);
    s.setProperty("--track-light", c.light);
    s.setProperty("--track-accent", c.accent);
  }

  // All server calls. Sent as text/plain so the browser does not block the reply,
  // which means we can check that the save really worked.
  async function api(action, data) {
    if (!C.SCRIPT_URL || !/^(https:\/\/|http:\/\/localhost)/.test(C.SCRIPT_URL) || /PASTE_/.test(C.SCRIPT_URL)) {
      throw new ApiError("The Apps Script link is not set in config.js.", "config");
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), C.REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(C.SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ action }, data || {})),
        signal: ctrl.signal
      });
    } catch (err) {
      throw new ApiError(err.name === "AbortError"
        ? "The server took too long to answer. Please try again."
        : "Could not reach the server. Check your internet connection.", "network");
    } finally {
      clearTimeout(timer);
    }
    let json;
    try { json = await res.json(); }
    catch (e) { throw new ApiError("The server sent an unexpected reply (" + res.status + ").", "bad_reply"); }
    if (!json || json.ok !== true) throw new ApiError((json && json.error) || "Request failed.", json && json.code);
    return json;
  }

  // Build elements safely: text is always set with textContent, never as HTML.
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
        else if (k in node && k !== "style") node[k] = v;
        else node.setAttribute(k, v);
      }
    }
    for (const ch of children.flat()) {
      if (ch == null || ch === false) continue;
      node.appendChild(typeof ch === "string" || typeof ch === "number" ? document.createTextNode(String(ch)) : ch);
    }
    return node;
  }

  function formatDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return `${DAYS[dt.getDay()]}, ${d} ${MONTHS[m - 1]} ${y}`;
  }

  function todayIso() {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  }

  function sessionLabel(key) {
    return String(key || "").replace(/^(?:Staff|Student)\s*-\s*/i, "").trim();
  }

  function readingText(s) {
    const parts = [];
    if (s && s.chapter) parts.push(s.chapter);
    if (s && s.pages) parts.push("p. " + s.pages);
    return parts.join(", ");
  }

  // CSV cell: quoted, and protected so Excel does not run text as a formula.
  function csvCell(v) {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function store(kind) {
    try { return kind === "local" ? window.localStorage : window.sessionStorage; }
    catch (e) { return null; }
  }
  function getStored(key) {
    for (const k of ["session", "local"]) {
      const st = store(k);
      try { const v = st && st.getItem(key); if (v) return v; } catch (e) { /* ignore */ }
    }
    return "";
  }
  function setStored(key, value, remember) {
    for (const k of ["session", "local"]) {
      const st = store(k);
      try { if (st) st.removeItem(key); } catch (e) { /* ignore */ }
    }
    if (!value) return;
    const st = store(remember ? "local" : "session");
    try { if (st) st.setItem(key, value); } catch (e) { /* ignore */ }
  }

  // Track text in the current language (falls back to English).
  function trackText(track, field) {
    const tr = C.TRACKS[track];
    const lang = window.I18N ? window.I18N.lang : "en";
    return (lang === "km" && tr.km && tr.km[field]) || tr[field];
  }

  function nameKey(name) {
    return String(name || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  }

  function shiftIso(iso, days) {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function siteBase() {
    const base = location.href.split(/[?#]/)[0];
    return base.substring(0, base.lastIndexOf("/") + 1);
  }

  window.BC = { trackText, nameKey, shiftIso, siteBase, C, ApiError, getTrack, applyTheme, api, el, formatDate, todayIso, sessionLabel, readingText, csvCell, getStored, setStored };
})();
