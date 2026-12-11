// CamTech Book Club - settings shared by every page.
// After you deploy the new Apps Script, paste its /exec link below.
window.BOOKCLUB_CONFIG = {
  SCRIPT_URL: "PASTE_YOUR_NEW_APPS_SCRIPT_EXEC_URL_HERE",

  DEFAULT_TRACK: "student",
  DEFAULT_TIME: "3:30 PM - 5:00 PM",
  DEFAULT_LOCATION: "CamTech University, lobby",

  // Dashboard
  REFRESH_MS: 30000,          // auto refresh every 30 seconds
  MIN_RESPONSES: 5,           // no "confirmed / low turnout" message until this many replies
  CONFIRM_RATE: 0.5,          // share of replies that must say "I'll Attend"
  REQUEST_TIMEOUT_MS: 20000,

  TRACKS: {
    student: {
      label: "Student Reading",
      icon: "🎓",
      section: "Student Section",
      nameLabel: "Student Full Name",
      namePlaceholder: "e.g. Sokha Chan",
      colors: { primary: "#183B70", hover: "#234E8C", light: "#EBF2FA", accent: "#C0D6F0" }
    },
    staff: {
      label: "Staff Reading",
      icon: "👔",
      section: "Staff & Faculty Section",
      nameLabel: "Staff / Faculty Full Name",
      namePlaceholder: "e.g. Dr. Dara Sok",
      colors: { primary: "#1B5E4B", hover: "#24755E", light: "#E6F4F0", accent: "#A7D7C5" }
    }
  }
};
