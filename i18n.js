// English / Khmer text for the public pages (vote, feedback, check-in).
// Elements use data-i18n="key" (text) or data-i18n-ph="key" (placeholder).
(function () {
  const DICT = {
    en: {
      brand: "CamTech Library Book Club",
      heading: "{track} & Discussion",
      fullName: "Full Name",
      email: "School Email",
      optional: "(optional)",
      emailHint: "Use the same email as your e-book portal account, so your Book Club points reach you.",
      selectSession: "Select Session",
      loadingSessions: "Loading sessions...",
      loadingBook: "Loading book details...",
      couldNotLoad: "Could not load sessions",
      tryAgain: "Try again",
      noSessions: "No upcoming session yet",
      noSessionsHint: "Please check back after the organiser adds the next session.",
      current: "Next",
      by: "by",
      willYouJoin: "Will you join us?",
      attend: "✅ I'll Attend",
      cant: "❌ Can't Attend",
      unsure: "🤔 Not Sure Yet",
      reasonLabel: "Reason for missing the session",
      reasonPh: "e.g. Class conflict, exam...",
      confirmCant: "Confirm \"Can't Attend\"",
      commentLabel: "Comments or book recommendations",
      commentPh: "Optional",
      rateLink: "⭐ Already joined a session? Rate it here",
      needName: "Please enter your full name first.",
      needEmail: "Please enter your school email (@camtech.edu.kh).",
      needReason: "Please tell us why you can't come.",
      noSession: "No session is open yet.",
      sending: "Sending...",
      notSaved: "Not saved: ",
      savedNew: "✅ Thank you, {name}! Saved for {session}: \"{status}\".",
      savedUpdate: "✅ Updated, {name}. Your answer for {session} is now \"{status}\".",
      // feedback
      fbHeading: "Rate a Session",
      fbSession: "Which session did you join?",
      fbNone: "No past sessions to rate yet.",
      fbRating: "Your rating",
      fbComment: "What did you like? What should we change?",
      fbSend: "Send feedback",
      fbNeedRating: "Please choose a rating.",
      fbThanks: "✅ Thank you, {name}! Your feedback for {session} is saved.",
      fbBack: "← Back to RSVP",
      r5: "5 ⭐ Excellent", r4: "4 ⭐ Very good", r3: "3 ⭐ Good", r2: "2 ⭐ Average", r1: "1 ⭐ Needs work",
      // check-in
      ciHeading: "Session Check-in",
      ciCode: "Check-in code",
      ciCodePh: "6 digits from the organiser",
      ciButton: "📍 I'm here",
      ciDone: "✅ Welcome, {name}! You are checked in for {session}.",
      ciAlready: "✅ You were already checked in, {name}.",
      ciNoSession: "This check-in link is not valid. Please scan the QR code again.",
      ciNeedCode: "Please enter the check-in code."
    },
    km: {
      brand: "ក្លឹបសៀវភៅ បណ្ណាល័យ CamTech",
      heading: "{track} និងការពិភាក្សា",
      fullName: "ឈ្មោះពេញ",
      email: "អ៊ីមែលសាលា",
      optional: "(មិនចាំបាច់)",
      emailHint: "សូមប្រើអ៊ីមែលដូចគណនី e-book portal របស់អ្នក ដើម្បីទទួលបានពិន្ទុ។",
      selectSession: "ជ្រើសរើសវគ្គ",
      loadingSessions: "កំពុងផ្ទុកវគ្គ...",
      loadingBook: "កំពុងផ្ទុកព័ត៌មានសៀវភៅ...",
      couldNotLoad: "មិនអាចផ្ទុកវគ្គបានទេ",
      tryAgain: "ព្យាយាមម្តងទៀត",
      noSessions: "មិនទាន់មានវគ្គបន្ទាប់នៅឡើយ",
      noSessionsHint: "សូមត្រឡប់មកវិញ ក្រោយពេលអ្នករៀបចំបន្ថែមវគ្គបន្ទាប់។",
      current: "បន្ទាប់",
      by: "ដោយ",
      willYouJoin: "តើអ្នកនឹងចូលរួមទេ?",
      attend: "✅ ខ្ញុំនឹងចូលរួម",
      cant: "❌ ខ្ញុំមិនអាចចូលរួម",
      unsure: "🤔 មិនទាន់ប្រាកដ",
      reasonLabel: "មូលហេតុដែលមិនអាចចូលរួម",
      reasonPh: "ឧ. ជាន់ម៉ោងរៀន ប្រឡង...",
      confirmCant: "បញ្ជាក់ \"មិនអាចចូលរួម\"",
      commentLabel: "មតិ ឬសៀវភៅដែលអ្នកណែនាំ",
      commentPh: "មិនចាំបាច់",
      rateLink: "⭐ បានចូលរួមវគ្គហើយ? វាយតម្លៃនៅទីនេះ",
      needName: "សូមបញ្ចូលឈ្មោះពេញរបស់អ្នកជាមុនសិន។",
      needEmail: "សូមបញ្ចូលអ៊ីមែលសាលារបស់អ្នក (@camtech.edu.kh)។",
      needReason: "សូមប្រាប់មូលហេតុដែលអ្នកមិនអាចមក។",
      noSession: "មិនទាន់មានវគ្គបើកនៅឡើយទេ។",
      sending: "កំពុងផ្ញើ...",
      notSaved: "មិនបានរក្សាទុក៖ ",
      savedNew: "✅ សូមអរគុណ {name}! បានរក្សាទុកសម្រាប់ {session}៖ \"{status}\"។",
      savedUpdate: "✅ បានកែប្រែ {name}។ ចម្លើយរបស់អ្នកសម្រាប់ {session} ឥឡូវគឺ \"{status}\"។",
      fbHeading: "វាយតម្លៃវគ្គ",
      fbSession: "តើអ្នកបានចូលរួមវគ្គណា?",
      fbNone: "មិនទាន់មានវគ្គកន្លងមកសម្រាប់វាយតម្លៃទេ។",
      fbRating: "ការវាយតម្លៃរបស់អ្នក",
      fbComment: "តើអ្នកចូលចិត្តអ្វី? គួរកែប្រែអ្វីខ្លះ?",
      fbSend: "ផ្ញើមតិ",
      fbNeedRating: "សូមជ្រើសរើសការវាយតម្លៃ។",
      fbThanks: "✅ សូមអរគុណ {name}! មតិរបស់អ្នកសម្រាប់ {session} ត្រូវបានរក្សាទុក។",
      fbBack: "← ត្រឡប់ទៅទំព័រឆ្លើយតប",
      r5: "5 ⭐ ល្អឥតខ្ចោះ", r4: "4 ⭐ ល្អណាស់", r3: "3 ⭐ ល្អ", r2: "2 ⭐ មធ្យម", r1: "1 ⭐ ត្រូវកែលម្អ",
      ciHeading: "ចុះឈ្មោះវត្តមាន",
      ciCode: "លេខកូដចុះឈ្មោះ",
      ciCodePh: "លេខ 6 ខ្ទង់ពីអ្នករៀបចំ",
      ciButton: "📍 ខ្ញុំមកដល់ហើយ",
      ciDone: "✅ សូមស្វាគមន៍ {name}! អ្នកបានចុះឈ្មោះវត្តមានសម្រាប់ {session}។",
      ciAlready: "✅ អ្នកបានចុះឈ្មោះរួចហើយ {name}។",
      ciNoSession: "តំណចុះឈ្មោះនេះមិនត្រឹមត្រូវទេ។ សូមស្កេនកូដ QR ម្តងទៀត។",
      ciNeedCode: "សូមបញ្ចូលលេខកូដចុះឈ្មោះ។"
    }
  };
  // Answers are stored in English so reports stay consistent; this only changes what people see.
  const STATUS_KM = { "I'll Attend": "ខ្ញុំនឹងចូលរួម", "Can't Attend": "ខ្ញុំមិនអាចចូលរួម", "Not Sure Yet": "មិនទាន់ប្រាកដ" };

  const LANG_KEY = "bookclub_lang";
  let lang = "en";
  try { lang = localStorage.getItem(LANG_KEY) || (navigator.language || "").startsWith("km") && "km" || "en"; } catch (e) { /* ignore */ }
  if (!DICT[lang]) lang = "en";

  function t(key, vars) {
    let s = (DICT[lang] && DICT[lang][key]) || DICT.en[key] || key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
    return s;
  }
  function statusText(status) { return lang === "km" ? (STATUS_KM[status] || status) : status; }

  function apply(root) {
    (root || document).querySelectorAll("[data-i18n]").forEach(n => { n.textContent = t(n.dataset.i18n); });
    (root || document).querySelectorAll("[data-i18n-ph]").forEach(n => { n.placeholder = t(n.dataset.i18nPh); });
    document.documentElement.lang = lang;
    document.body.classList.toggle("lang-km", lang === "km");
    document.querySelectorAll(".lang-toggle button").forEach(b => b.classList.toggle("active", b.dataset.lang === lang));
  }

  function setLang(l) {
    lang = DICT[l] ? l : "en";
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
    apply();
    document.dispatchEvent(new CustomEvent("langchange"));
  }

  function mountToggle(container) {
    const wrap = document.createElement("div");
    wrap.className = "lang-toggle";
    [["en", "English"], ["km", "ខ្មែរ"]].forEach(([code, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.lang = code;
      b.textContent = label;
      b.addEventListener("click", () => setLang(code));
      wrap.appendChild(b);
    });
    container.appendChild(wrap);
  }

  window.I18N = { t, apply, setLang, mountToggle, statusText, get lang() { return lang; } };
})();
