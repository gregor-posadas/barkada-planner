/** @OnlyCurrentDoc */
/**
 * Barkada Planner backend. Paste into Extensions > Apps Script of a Google Sheet,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 * Tabs "Plans" and "Responses" are created on first use.
 */
var PLAN_COLS = ["id", "title", "place", "start", "end", "host", "description", "options", "events", "constraints", "updated"];
var RESP_COLS = ["plan", "name", "days", "votes", "note", "updated"];
var JSON_COLS = { options: 1, events: 1, constraints: 1, days: 1, votes: 1 };

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.plan) return out_(planPayload_(p.plan));
    return out_({ plans: readAll_("Plans", PLAN_COLS) });
  } catch (err) { return out_({ error: String(err.message || err) }); }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var b = JSON.parse(e.postData.contents);
    var now = new Date().toISOString();
    if (b.action === "respond") {
      var name = clean_(b.name, 40);
      if (!name) throw new Error("Name is required.");
      if (!readOne_("Plans", PLAN_COLS, "id", b.plan)) throw new Error("Plan not found.");
      upsert_("Responses", RESP_COLS, function (r) { return r.plan === b.plan && lc_(r.name) === lc_(name); },
        { plan: b.plan, name: name, days: cleanMap_(b.days), votes: cleanMap_(b.votes), note: clean_(b.note, 300), updated: now });
      return out_(planPayload_(b.plan));
    }
    if (b.action === "deleteResponse") {
      remove_("Responses", RESP_COLS, function (r) { return r.plan === b.plan && lc_(r.name) === lc_(b.name); });
      return out_(planPayload_(b.plan));
    }
    if (b.action === "savePlan") {
      var p = b.plan || {};
      var id = String(p.id || "").replace(/[^a-z0-9-]/gi, "").slice(0, 60);
      if (!id || !p.title || !/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end)) throw new Error("Plan needs a name and dates.");
      if (JSON.stringify(p).length > 20000) throw new Error("Plan is too long.");
      upsert_("Plans", PLAN_COLS, function (r) { return r.id === id; }, {
        id: id, title: clean_(p.title, 80), place: clean_(p.place, 120), start: p.start, end: p.end, host: clean_(p.host, 40),
        description: clean_(p.description, 600), options: p.options || [], events: p.events || [], constraints: p.constraints || [], updated: now
      });
      return out_({ ok: true, id: id });
    }
    throw new Error("Unknown action.");
  } catch (err) {
    return out_({ error: String(err.message || err) });
  } finally { lock.releaseLock(); }
}

function planPayload_(id) {
  return { plan: readOne_("Plans", PLAN_COLS, "id", id), responses: readAll_("Responses", RESP_COLS).filter(function (r) { return r.plan === id; }) };
}

function sheet_(name, cols) {
  var ss = SpreadsheetApp.getActive();
  var s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(cols); s.setFrozenRows(1); s.getRange("A:Z").setNumberFormat("@"); }
  return s;
}
function readAll_(name, cols) {
  var v = sheet_(name, cols).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < v.length; i++) out.push(rowToObj_(v[i], cols));
  return out;
}
function readOne_(name, cols, field, value) {
  var all = readAll_(name, cols);
  for (var i = 0; i < all.length; i++) if (all[i][field] === value) return all[i];
  return null;
}
function rowToObj_(row, cols) {
  var o = {};
  cols.forEach(function (c, i) {
    var x = row[i];
    if (x instanceof Date) x = Utilities.formatDate(x, "UTC", "yyyy-MM-dd");
    x = x === null || x === undefined ? "" : String(x);
    if (JSON_COLS[c]) { try { x = x ? JSON.parse(x) : (c === "options" || c === "events" || c === "constraints" ? [] : {}); } catch (e) { x = c === "days" || c === "votes" ? {} : []; } }
    o[c] = x;
  });
  return o;
}
function objToRow_(o, cols) {
  return cols.map(function (c) { var x = o[c]; return JSON_COLS[c] ? JSON.stringify(x || (c === "days" || c === "votes" ? {} : [])) : (x == null ? "" : String(x)); });
}
function upsert_(name, cols, match, obj) {
  var s = sheet_(name, cols);
  var v = s.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    if (match(rowToObj_(v[i], cols))) { s.getRange(i + 1, 1, 1, cols.length).setValues([objToRow_(obj, cols)]); return; }
  }
  s.appendRow(objToRow_(obj, cols));
}
function remove_(name, cols, match) {
  var s = sheet_(name, cols);
  var v = s.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (match(rowToObj_(v[i], cols))) s.deleteRow(i + 1);
}
function clean_(s, n) { return String(s == null ? "" : s).trim().slice(0, n); }
function lc_(s) { return String(s || "").trim().toLowerCase(); }
function cleanMap_(m) {
  var o = {};
  if (m && typeof m === "object") Object.keys(m).slice(0, 200).forEach(function (k) { if (/^[\w-]{1,60}$/.test(k) && /^[ymn]$/.test(m[k])) o[k] = m[k]; });
  return o;
}
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
