// CamTech Book Club - settings shared by every page.
window.BOOKCLUB_CONFIG = {
  // Paste the /exec link of your deployed Apps Script here (Deploy > Manage deployments).
  // The GitHub check "config" fails while this is empty, so you will notice before students do.
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxgycg_tz4lCGXhTo34O733dNbPWl_B7sQ0AFNXNnzgc5PEOzBA02R0SmtvfRWXzW14/exec",

  DEFAULT_TRACK: "student",
  DEFAULT_TIME: "3:30 PM - 5:00 PM",
  DEFAULT_LOCATION: "CamTech University, lobby",

  // No sessions on these days (CamTech Academic Calendar 2026-2027). New sessions skip them. Add next year's dates here.
  CLOSED: [
    { name: "Term 1 break", from: "2027-01-31", to: "2027-02-14" },
    { name: "Khmer New Year", from: "2027-04-12", to: "2027-04-18" },
    { name: "Term 2 break", from: "2027-05-30", to: "2027-06-13" },
    { name: "Term 3 break", from: "2027-09-05", to: "2027-09-18" }
  ],

  // Dashboard
  REFRESH_MS: 30000,          // auto refresh every 30 seconds
  MIN_RESPONSES: 5,           // no "confirmed / low turnout" message until this many replies
  CONFIRM_RATE: 0.5,          // share of replies that must say "I'll Attend"
  REQUEST_TIMEOUT_MS: 20000,

  TRACKS: {
    student: {
      label: "Student Reading",
      weekday: 6,                 // sessions are on Saturday (0 = Sunday ... 6 = Saturday)
      icon: "🎓",
      section: "Student Section",
      nameLabel: "Student Full Name",
      namePlaceholder: "e.g. Sokha Chan",
      km: { label: "ការអានរបស់និស្សិត", section: "ផ្នែកនិស្សិត", nameLabel: "ឈ្មោះពេញរបស់និស្សិត" },
      colors: { primary: "#183B70", hover: "#234E8C", light: "#EBF2FA", accent: "#C0D6F0" }
    },
    staff: {
      label: "Staff Reading",
      weekday: 5,                 // sessions are on Friday
      icon: "👔",
      section: "Staff & Faculty Section",
      nameLabel: "Staff / Faculty Full Name",
      namePlaceholder: "e.g. Dr. Dara Sok",
      km: { label: "ការអានរបស់បុគ្គលិក", section: "ផ្នែកបុគ្គលិក និងសាស្ត្រាចារ្យ", nameLabel: "ឈ្មោះពេញរបស់បុគ្គលិក / សាស្ត្រាចារ្យ" },
      colors: { primary: "#1B5E4B", hover: "#24755E", light: "#E6F4F0", accent: "#A7D7C5" }
    }
  }
};
