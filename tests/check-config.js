// Fails if config.js has no real Apps Script link, so an empty link is caught before students see it.
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../config.js", "utf8");
const m = src.match(/SCRIPT_URL:\s*"([^"]*)"/);
const url = m ? m[1] : "";
if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) {
  console.error("config.js SCRIPT_URL is not set to a deployed Apps Script /exec link. Found: " + JSON.stringify(url));
  process.exit(1);
}
console.log("config.js SCRIPT_URL looks right: " + url);
