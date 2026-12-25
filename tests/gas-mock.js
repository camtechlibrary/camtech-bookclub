// Minimal fake of the Apps Script services Code.gs uses, so the real file can run in Node.
const fs = require("fs");
const vm = require("vm");
const crypto = require("crypto");

function makeSheet(name) {
  const data = []; // array of rows (arrays)
  let maxRows = 1000;
  const sh = {
    name, data,
    getLastRow: () => { for (let i = data.length - 1; i >= 0; i--) if (data[i] && data[i].some(v => v !== "")) return i + 1; return 0; },
    getMaxRows: () => maxRows,
    setFrozenRows: () => sh,
    deleteRow: n => { data.splice(n - 1, 1); maxRows--; },
    getRange: (r, c, nr = 1, nc = 1) => ({
      setValues(vals) {
        vals.forEach((row, i) => {
          data[r - 1 + i] = data[r - 1 + i] || [];
          row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = v; });
        });
        return this;
      },
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = [];
          for (let j = 0; j < nc; j++) { const v = (data[r - 1 + i] || [])[c - 1 + j]; row.push(v == null ? "" : v); }
          out.push(row);
        }
        return out;
      },
      setNumberFormat() { return this; },
      setFontWeight() { return this; }
    })
  };
  return sh;
}

function createEnv(props) {
  const sheets = {};
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = makeSheet(n))
  };
  const cache = {};
  const fetches = [];
  const signed = buf => Array.from(buf).map(b => (b > 127 ? b - 256 : b));
  const unsigned = arr => Buffer.from(arr.map(b => (b + 256) % 256));
  const ctx = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: text => ({ text, setMimeType() { return this; }, getContent() { return text; } })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      sleep: () => {},
      formatDate: (d, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d),
      newBlob: s => ({ getBytes: () => signed(Buffer.from(s, "utf8")) }),
      computeHmacSha256Signature: (value, key) =>
        signed(crypto.createHmac("sha256", unsigned(key)).update(unsigned(value)).digest())
    },
    ScriptApp: (() => {
      const triggers = [];
      const builder = fn => { const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, inTimezone: () => b,
        create: () => { const t = { getHandlerFunction: () => fn }; triggers.push(t); return t; } }; return b; };
      return { getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: builder };
    })(),
    UrlFetchApp: {
      fetch: (url, opts) => { fetches.push({ url, opts }); if (ctx.fakeFetch) { const r = ctx.fakeFetch(url, opts); if (r) return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body) }; } return { getResponseCode: () => 200, getContentText: () => "{}" }; }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + "/../apps-script/Code.gs", "utf8"), ctx);
  return { ctx, sheets, cache, fetches, props };
}

module.exports = { createEnv };
