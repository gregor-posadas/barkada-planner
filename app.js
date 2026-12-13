/* Barkada Planner: pick dates everyone can make.
   Data lives in a Google Sheet behind a small Apps Script web app (see apps-script/Code.gs).
   If no API_URL is set in config.js, it runs in local mode with seed.js (this browser only). */
(function () {
  "use strict";

  const API = (window.CONFIG && window.CONFIG.API_URL) || "";
  const LOCAL = !API;
  const LS_DB = "bp-local-db-v1";
  const LS_NAME = "bp-my-name";
  const STATES = ["y", "m", "n"];
  const LABEL = { y: "Available", m: "Maybe", n: "Can't" };
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- dates (all as YYYY-MM-DD strings, computed in UTC) ----------
  const toD = (s) => new Date(s + "T00:00:00Z");
  const toS = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = toD(s); d.setUTCDate(d.getUTCDate() + n); return toS(d); };
  const dow = (s) => toD(s).getUTCDay();
  const isWeekend = (s) => dow(s) === 0 || dow(s) === 6;
  const fmt = (s) => { const d = toD(s); return `${WD[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const fmtShort = (s) => { const d = toD(s); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  function range(a, b) { const out = []; if (!a || !b) return out; for (let s = a; s <= b && out.length < 120; s = addDays(s, 1)) out.push(s); return out; }
  const fmtRange = (a, b) => (a === b ? fmt(a) : `${fmt(a)} to ${fmt(b)}`);

  // ---------- data layer ----------
  function expandRule(rule, days) {
    const out = {};
    if (!rule) return out;
    days.forEach((d) => {
      let v = rule.default || "";
      if (rule.weekday && !isWeekend(d)) v = rule.weekday;
      if (rule.weekend && isWeekend(d)) v = rule.weekend;
      if (rule.before && d < rule.before) v = rule.beforeValue || "n";
      if (rule.days && rule.days[d]) v = rule.days[d];
      if (v) out[d] = v;
    });
    return out;
  }
  function seedDb() {
    const S = window.SEED || { plans: [], responses: [] };
    const plans = S.plans.map((p) => ({ ...p, updated: new Date().toISOString() }));
    const responses = S.responses.map((r) => {
      const p = plans.find((x) => x.id === r.plan);
      return { plan: r.plan, name: r.name, days: r.days || expandRule(r.rule, range(p.start, p.end)), votes: r.votes || {}, note: r.note || "", updated: new Date().toISOString() };
    });
    return { plans, responses };
  }
  function localDb() {
    try { const db = JSON.parse(localStorage.getItem(LS_DB)); if (db && db.plans) return db; } catch (e) {}
    const db = seedDb(); localStorage.setItem(LS_DB, JSON.stringify(db)); return db;
  }
  const saveLocal = (db) => localStorage.setItem(LS_DB, JSON.stringify(db));
  const key = (n) => String(n || "").trim().toLowerCase();

  async function apiGet(params) {
    if (LOCAL) {
      const db = localDb();
      if (params.plan) {
        const plan = db.plans.find((p) => p.id === params.plan);
        return { plan: plan || null, responses: db.responses.filter((r) => r.plan === params.plan) };
      }
      return { plans: db.plans };
    }
    const url = API + "?" + new URLSearchParams(params).toString();
    const res = await fetch(url, { redirect: "follow" });
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j;
  }
  async function apiPost(body) {
    if (LOCAL) {
      const db = localDb();
      const now = new Date().toISOString();
      if (body.action === "respond") {
        const i = db.responses.findIndex((r) => r.plan === body.plan && key(r.name) === key(body.name));
        const row = { plan: body.plan, name: body.name.trim(), days: body.days, votes: body.votes, note: body.note, updated: now };
        if (i >= 0) db.responses[i] = row; else db.responses.push(row);
      } else if (body.action === "deleteResponse") {
        db.responses = db.responses.filter((r) => !(r.plan === body.plan && key(r.name) === key(body.name)));
      } else if (body.action === "savePlan") {
        const i = db.plans.findIndex((p) => p.id === body.plan.id);
        const row = { ...body.plan, updated: now };
        if (i >= 0) db.plans[i] = row; else db.plans.push(row);
      }
      saveLocal(db);
      return body.action === "savePlan" ? { ok: true, id: body.plan.id } : apiGet({ plan: body.plan });
    }
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), redirect: "follow" });
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j;
  }

  // ---------- state ----------
  const app = $("#app");
  const state = { plan: null, responses: [], view: "group", me: localStorage.getItem(LS_NAME) || "", mine: { days: {}, votes: {}, note: "" }, dirty: false, selDay: null, winLen: 3 };

  function toast(msg, bad) {
    const t = $("#toast"); t.textContent = msg; t.className = "toast show" + (bad ? " bad" : "");
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = "toast"), 3200);
  }
  const planUrl = (id) => location.origin + location.pathname + "?p=" + encodeURIComponent(id);

  // ---------- router ----------
  async function route() {
    const id = new URLSearchParams(location.search).get("p");
    app.innerHTML = `<p class="muted loading">Loading…</p>`;
    try {
      if (id) await loadPlan(id); else await loadHome();
    } catch (e) {
      app.innerHTML = `<div class="card"><h2>Couldn't load the planner</h2><p>${esc(e.message)}</p><p>Check your connection and <a href="">try again</a>.</p></div>`;
    }
  }

  // ---------- home ----------
  async function loadHome() {
    const { plans } = await apiGet({});
    document.title = "Barkada Planner";
    const list = (plans || []).slice().sort((a, b) => (a.start < b.start ? 1 : -1));
    app.innerHTML = `
      <header class="hero"><h1>Barkada Planner</h1><p>Find the dates everyone can actually make.</p></header>
      ${LOCAL ? localBanner() : ""}
      <section class="card"><h2>Plans</h2>
        ${list.length ? `<ul class="plans">${list.map((p) => `<li><a href="?p=${encodeURIComponent(p.id)}"><strong>${esc(p.title)}</strong><span>${esc(fmtRange(p.start, p.end))}${p.place ? " · " + esc(p.place) : ""}</span></a></li>`).join("")}</ul>` : `<p class="muted">No plans yet. Start one below.</p>`}
      </section>
      <section class="card"><h2>Start a new plan</h2>${planForm({})}</section>`;
    bindPlanForm(null);
  }

  function localBanner() {
    return `<div class="banner">Local mode: changes save in this browser only. Connect the Google Sheet in <code>config.js</code> to share responses.</div>`;
  }

  // ---------- plan form (create + edit) ----------
  function planForm(p) {
    const opts = (p.options || []).map((o) => [o.label, o.start, o.end, o.note || ""].join(" | ")).join("\n");
    const evs = (p.events || []).map((e) => `${e.date} | ${e.label}`).join("\n");
    return `<form id="planForm" class="form">
      <label>Plan name<input name="title" required maxlength="80" value="${esc(p.title || "")}" placeholder="Beach weekend in La Union"></label>
      <label>Where<input name="place" maxlength="120" value="${esc(p.place || "")}" placeholder="Optional"></label>
      <div class="row2">
        <label>First possible day<input type="date" name="start" required value="${esc(p.start || "")}"></label>
        <label>Last possible day<input type="date" name="end" required value="${esc(p.end || "")}"></label>
      </div>
      <label>Organizer<input name="host" maxlength="40" value="${esc(p.host || localStorage.getItem(LS_NAME) || "")}" placeholder="Your name"></label>
      <label>Message to the group<textarea name="description" rows="3" maxlength="600">${esc(p.description || "")}</textarea></label>
      <label>Date options to vote on <small>One per line: name | first day | last day | note</small>
        <textarea name="options" rows="3" placeholder="Resort trip | 2027-01-03 | 2027-01-05 | Sun to Tue">${esc(opts)}</textarea></label>
      <label>Key dates <small>One per line: date | what's happening</small>
        <textarea name="events" rows="3" placeholder="2027-01-09 | Baptismal">${esc(evs)}</textarea></label>
      <label>Things to keep in mind <small>One per line</small>
        <textarea name="constraints" rows="3">${esc((p.constraints || []).join("\n"))}</textarea></label>
      <button class="btn primary" type="submit">${p.id ? "Save plan" : "Create plan"}</button>
    </form>`;
  }
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  function bindPlanForm(existing) {
    const f = $("#planForm");
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(f);
      const start = fd.get("start"), end = fd.get("end");
      if (end < start) return toast("The last day has to be on or after the first day.", true);
      if (range(start, end).length > 92) return toast("Keep the range to about three months or less.", true);
      const lines = (s) => String(s || "").split("\n").map((l) => l.trim()).filter(Boolean);
      const options = []; const bad = [];
      lines(fd.get("options")).forEach((l, i) => {
        const [label, a, b, note] = l.split("|").map((x) => (x || "").trim());
        if (!label || !isDate(a) || (b && !isDate(b))) return bad.push(l);
        options.push({ id: (existing && existing.options && existing.options[i] && existing.options[i].label === label) ? existing.options[i].id : slug(label) + "-" + i, label, start: a, end: b || a, note: note || "" });
      });
      const events = [];
      lines(fd.get("events")).forEach((l) => {
        const [date, ...rest] = l.split("|").map((x) => x.trim());
        if (!isDate(date)) return bad.push(l);
        events.push({ date, label: rest.join(" | ") });
      });
      if (bad.length) return toast(`Check this line: "${bad[0]}". Dates look like 2027-01-03.`, true);
      const plan = {
        id: existing ? existing.id : slug(fd.get("title")) + "-" + Math.random().toString(36).slice(2, 6),
        title: fd.get("title").trim(), place: fd.get("place").trim(), start, end,
        host: fd.get("host").trim(), description: fd.get("description").trim(),
        options, events, constraints: lines(fd.get("constraints")),
      };
      const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Saving…";
      try {
        await apiPost({ action: "savePlan", plan });
        if (existing) { toast("Plan saved."); await loadPlan(plan.id); }
        else location.href = "?p=" + encodeURIComponent(plan.id);
      } catch (e) { toast("Couldn't save: " + e.message, true); btn.disabled = false; btn.textContent = existing ? "Save plan" : "Create plan"; }
    });
  }
  const slug = (s) => String(s || "plan").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "plan";

  // ---------- plan page ----------
  async function loadPlan(id) {
    const data = await apiGet({ plan: id });
    if (!data.plan) { app.innerHTML = `<div class="card"><h2>Plan not found</h2><p><a href="./">See all plans</a></p></div>`; return; }
    state.plan = data.plan; state.responses = data.responses || [];
    document.title = data.plan.title + " · Barkada Planner";
    pickMine();
    renderPlan();
  }
  function pickMine() {
    const r = state.responses.find((x) => key(x.name) === key(state.me));
    state.mine = r ? { days: { ...r.days }, votes: { ...(r.votes || {}) }, note: r.note || "" } : { days: {}, votes: {}, note: "" };
    state.dirty = false;
  }

  function people() { return state.responses.slice().sort((a, b) => a.name.localeCompare(b.name)); }
  const val = (r, d) => (r.days && r.days[d]) || "";
  const score = (v) => (v === "y" ? 1 : v === "m" ? 0.5 : 0);

  function dayStats(d) {
    const out = { y: [], m: [], n: [], "": [] };
    people().forEach((r) => out[val(r, d)].push(r.name));
    return out;
  }

  function renderPlan() {
    const p = state.plan;
    const days = range(p.start, p.end);
    app.innerHTML = `
      <nav class="crumbs"><a href="./">All plans</a></nav>
      ${LOCAL ? localBanner() : ""}
      <header class="card head">
        <h1>${esc(p.title)}</h1>
        <p class="meta">${esc(fmtRange(p.start, p.end))}${p.place ? " · " + esc(p.place) : ""}${p.host ? " · organized by " + esc(p.host) : ""}</p>
        ${p.description ? `<p>${esc(p.description)}</p>` : ""}
        ${(p.constraints || []).length ? `<ul class="constraints">${p.constraints.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
        <div class="actions"><button class="btn" id="share">Copy link to share</button></div>
      </header>

      <section class="card">
        <div class="tabs" role="tablist">
          <button role="tab" class="${state.view === "group" ? "on" : ""}" data-view="group" aria-selected="${state.view === "group"}">Everyone</button>
          <button role="tab" class="${state.view === "me" ? "on" : ""}" data-view="me" aria-selected="${state.view === "me"}">My availability</button>
        </div>
        ${state.view === "me" ? meControls() : groupLegend()}
        ${calendar(days)}
        ${state.view === "me" ? meFooter() : `<div id="dayDetail" class="daydetail">${state.selDay ? dayDetail(state.selDay) : `<p class="muted">Tap a day to see who's free.</p>`}</div>`}
      </section>

      ${(p.options || []).length ? `<section class="card"><h2>Options</h2>${optionCards()}</section>` : ""}

      <section class="card"><h2>Best dates so far</h2>
        <label class="inline">Trip length
          <select id="winLen">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === state.winLen ? "selected" : ""}>${n} day${n > 1 ? "s" : ""}</option>`).join("")}</select>
        </label>
        ${bestWindows(days)}
      </section>

      <section class="card"><h2>Who's responded (${state.responses.length})</h2>${peopleList()}</section>

      <details class="card edit"><summary>Edit this plan</summary>${planForm(p)}</details>`;
    bindPlan();
  }

  function groupLegend() {
    const n = state.responses.length;
    return `<p class="legend"><span class="sw s100"></span>everyone free <span class="sw s60"></span>most <span class="sw s20"></span>few <span class="sw s0"></span>nobody <span class="wkd">Sat/Sun shaded</span> · ${n} ${n === 1 ? "person" : "people"}</p>`;
  }
  function meControls() {
    const names = people().map((r) => `<option value="${esc(r.name)}">`).join("");
    return `<div class="me">
      <label>Your name<input id="myName" list="names" autocomplete="name" maxlength="40" value="${esc(state.me)}" placeholder="Type your name"></label>
      <datalist id="names">${names}</datalist>
      <p class="muted small">Tap a day to switch between <b class="y">available</b>, <b class="m">maybe</b>, <b class="n">can't</b>, and blank.</p>
      <div class="quick">
        <button class="btn sm" data-fill="all">All available</button>
        <button class="btn sm" data-fill="weekdays">Weekdays only</button>
        <button class="btn sm" data-fill="weekends">Weekends only</button>
        <button class="btn sm ghost" data-fill="clear">Clear</button>
      </div>
    </div>`;
  }
  function meFooter() {
    const opts = state.plan.options || [];
    return `<div class="mefoot">
      ${opts.length ? `<h3>Your vote on the options</h3>${opts.map((o) => `
        <div class="vote"><span>${esc(o.label)}</span>
          <div class="seg" role="group" aria-label="Vote for ${esc(o.label)}">
            ${["y", "m", "n"].map((v) => `<button data-vote="${esc(o.id)}" data-v="${v}" class="${state.mine.votes[o.id] === v ? "on " + v : ""}" aria-pressed="${state.mine.votes[o.id] === v}">${{ y: "Yes", m: "Maybe", n: "No" }[v]}</button>`).join("")}
          </div></div>`).join("")}` : ""}
      <label>Note for the group<textarea id="myNote" rows="2" maxlength="300" placeholder="e.g. I can drive, free after 5 PM on weekdays">${esc(state.mine.note)}</textarea></label>
      <div class="actions"><button class="btn primary" id="saveMine">Save my availability</button>
      ${state.responses.some((r) => key(r.name) === key(state.me)) ? `<button class="btn ghost" id="delMine">Remove my response</button>` : ""}</div>
    </div>`;
  }

  function calendar(days) {
    if (!days.length) return "";
    const evByDay = {};
    (state.plan.events || []).forEach((e) => (evByDay[e.date] = evByDay[e.date] || []).push(e.label));
    const optByDay = {};
    (state.plan.options || []).forEach((o) => range(o.start, o.end).forEach((d) => (optByDay[d] = true)));
    const n = state.responses.length;
    let cells = "";
    const first = days[0];
    for (let i = 0; i < dow(first); i++) cells += `<div class="cell pad"></div>`;
    days.forEach((d) => {
      const dt = toD(d); const ev = evByDay[d] || [];
      let cls = "cell" + (isWeekend(d) ? " wkd" : "") + (optByDay[d] ? " opt" : "") + (state.selDay === d && state.view === "group" ? " sel" : "");
      let inner = `<span class="dn">${dt.getUTCDate() === 1 || d === first ? MON[dt.getUTCMonth()] + " " : ""}${dt.getUTCDate()}</span>`;
      let aria = fmt(d);
      if (state.view === "group") {
        const s = dayStats(d); const pts = s.y.length + s.m.length * 0.5;
        const pct = n ? pts / n : 0;
        const bucket = n === 0 ? "s0" : pct >= 0.999 ? "s100" : pct >= 0.6 ? "s60" : pct > 0 ? "s20" : "s0";
        cls += " " + bucket;
        inner += `<span class="ct">${s.y.length}${s.m.length ? `<small>+${s.m.length}</small>` : ""}</span>`;
        aria += `: ${s.y.length} available, ${s.m.length} maybe, ${s.n.length} can't`;
      } else {
        const v = state.mine.days[d] || "";
        cls += " mine " + (v || "blank");
        inner += `<span class="ct">${v ? { y: "✓", m: "?", n: "✕" }[v] : ""}</span>`;
        aria += ": " + (v ? LABEL[v] : "not set");
      }
      if (ev.length) { inner += `<span class="ev" title="${esc(ev.join("; "))}">${esc(ev[0])}${ev.length > 1 ? " +" + (ev.length - 1) : ""}</span>`; aria += ". " + ev.join("; "); }
      cells += `<button class="${cls}" data-day="${d}" aria-label="${esc(aria)}">${inner}</button>`;
    });
    return `<div class="cal"><div class="wd">${WD.map((w) => `<span>${w}</span>`).join("")}</div><div class="grid">${cells}</div></div>`;
  }

  function dayDetail(d) {
    const s = dayStats(d);
    const ev = (state.plan.events || []).filter((e) => e.date === d).map((e) => e.label);
    const line = (k, names) => (names.length ? `<p><b class="${k}">${LABEL[k]}:</b> ${names.map(esc).join(", ")}</p>` : "");
    return `<h3>${fmt(d)}</h3>${ev.length ? `<p class="muted">${ev.map(esc).join(" · ")}</p>` : ""}
      ${line("y", s.y)}${line("m", s.m)}${line("n", s.n)}${s[""].length ? `<p class="muted">No answer: ${s[""].map(esc).join(", ")}</p>` : ""}
      ${!state.responses.length ? `<p class="muted">Nobody has responded yet.</p>` : ""}`;
  }

  function windowFit(r, ds) {
    const vals = ds.map((d) => val(r, d));
    if (vals.every((v) => v === "y")) return "y";
    if (vals.every((v) => v === "y" || v === "m")) return "m";
    return "n";
  }
  function optionCards() {
    return state.plan.options.map((o) => {
      const ds = range(o.start, o.end);
      const fit = { y: [], m: [], n: [] };
      people().forEach((r) => fit[windowFit(r, ds)].push(r.name));
      const votes = { y: [], m: [], n: [] };
      people().forEach((r) => { const v = r.votes && r.votes[o.id]; if (v) votes[v].push(r.name); });
      const total = state.responses.length;
      const wk = ds.filter(isWeekend).length;
      return `<article class="opt">
        <div class="opthead"><h3>${esc(o.label)}</h3><span class="pill">${fit.y.length}/${total} free${fit.m.length ? ` · ${fit.m.length} maybe` : ""}</span></div>
        <p class="meta">${esc(fmtRange(o.start, o.end))} · ${ds.length} day${ds.length > 1 ? "s" : ""}${wk ? `, ${wk} on a weekend` : ", all weekdays"}</p>
        ${o.note ? `<p>${esc(o.note)}</p>` : ""}
        <div class="bar" aria-hidden="true"><span class="y" style="width:${total ? (fit.y.length / total) * 100 : 0}%"></span><span class="m" style="width:${total ? (fit.m.length / total) * 100 : 0}%"></span></div>
        <p class="small">${fit.y.length ? `<b class="y">Free every day:</b> ${fit.y.map(esc).join(", ")}. ` : ""}${fit.m.length ? `<b class="m">Maybe:</b> ${fit.m.map(esc).join(", ")}. ` : ""}${fit.n.length ? `<b class="n">Can't make all of it:</b> ${fit.n.map(esc).join(", ")}.` : ""}</p>
        ${votes.y.length + votes.m.length + votes.n.length ? `<p class="small muted">Votes: ${votes.y.length} yes, ${votes.m.length} maybe, ${votes.n.length} no${votes.y.length ? ` (yes: ${votes.y.map(esc).join(", ")})` : ""}</p>` : ""}
      </article>`;
    }).join("");
  }

  function bestWindows(days) {
    const L = state.winLen; const ppl = people();
    if (!ppl.length) return `<p class="muted">Once people respond, the best stretches of dates show up here.</p>`;
    const wins = [];
    for (let i = 0; i + L <= days.length; i++) {
      const ds = days.slice(i, i + L);
      let pts = 0; const free = [], maybe = [];
      ppl.forEach((r) => { const f = windowFit(r, ds); if (f === "y") { pts += 1; free.push(r.name); } else if (f === "m") { pts += 0.5; maybe.push(r.name); } });
      const wkdays = ds.filter((d) => !isWeekend(d)).length;
      wins.push({ ds, pts, free, maybe, wkdays });
    }
    wins.sort((a, b) => b.pts - a.pts || b.free.length - a.free.length || b.wkdays - a.wkdays || (a.ds[0] < b.ds[0] ? -1 : 1));
    const top = wins.filter((w) => w.pts > 0).slice(0, 5);
    if (!top.length) return `<p class="muted">No ${L}-day stretch works for anyone yet.</p>`;
    return `<ol class="best">${top.map((w) => `<li>
      <div><b>${esc(fmtRange(w.ds[0], w.ds[w.ds.length - 1]))}</b> <span class="pill">${w.free.length}/${ppl.length} free${w.maybe.length ? ` · ${w.maybe.length} maybe` : ""}</span>${w.wkdays === w.ds.length ? ` <span class="pill soft">all weekdays</span>` : ""}</div>
      <div class="small muted">${w.free.length ? "Free: " + w.free.map(esc).join(", ") : ""}${w.maybe.length ? `${w.free.length ? " · " : ""}Maybe: ${w.maybe.map(esc).join(", ")}` : ""}</div>
    </li>`).join("")}</ol>`;
  }

  function peopleList() {
    if (!state.responses.length) return `<p class="muted">Nobody yet. Be the first: open "My availability" above.</p>`;
    return `<ul class="people">${people().map((r) => {
      const ds = range(state.plan.start, state.plan.end);
      const y = ds.filter((d) => val(r, d) === "y").length;
      return `<li><button class="link" data-person="${esc(r.name)}">${esc(r.name)}</button> <span class="muted small">${y} day${y === 1 ? "" : "s"} free${r.updated ? " · updated " + esc(fmtShort(String(r.updated).slice(0, 10))) : ""}</span>${r.note ? `<div class="small">${esc(r.note)}</div>` : ""}</li>`;
    }).join("")}</ul><p class="muted small">Tap a name to edit that person's response (for example, to fill it in for a friend).</p>`;
  }

  // ---------- events ----------
  function bindPlan() {
    $("#share").onclick = async () => {
      const url = planUrl(state.plan.id);
      try {
        if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: state.plan.title, url });
        else { await navigator.clipboard.writeText(url); toast("Link copied. Paste it in the group chat."); }
      } catch (e) { prompt("Copy this link:", url); }
    };
    app.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => {
      if (state.view === "me" && state.dirty && !confirm("You have unsaved changes. Leave without saving?")) return;
      state.view = b.dataset.view; if (state.view === "group") pickMine(); renderPlan();
    }));
    app.querySelectorAll(".cell[data-day]").forEach((c) => (c.onclick = () => {
      const d = c.dataset.day;
      if (state.view === "group") { state.selDay = d; app.querySelectorAll(".cell.sel").forEach((x) => x.classList.remove("sel")); c.classList.add("sel"); $("#dayDetail").innerHTML = dayDetail(d); return; }
      if (!state.me.trim()) { toast("Type your name first.", true); $("#myName").focus(); return; }
      const cur = state.mine.days[d] || "";
      const next = cur === "" ? "y" : cur === "y" ? "m" : cur === "m" ? "n" : "";
      if (next) state.mine.days[d] = next; else delete state.mine.days[d];
      state.dirty = true;
      c.className = c.className.replace(/\b(y|m|n|blank)\b/g, "").trim() + " " + (next || "blank");
      $(".ct", c).textContent = next ? { y: "✓", m: "?", n: "✕" }[next] : "";
      c.setAttribute("aria-label", fmt(d) + ": " + (next ? LABEL[next] : "not set"));
    }));
    const nm = $("#myName");
    if (nm) {
      nm.addEventListener("change", () => {
        state.me = nm.value.trim(); localStorage.setItem(LS_NAME, state.me);
        const exists = state.responses.some((r) => key(r.name) === key(state.me));
        if (exists && (!state.dirty || confirm(`Load ${state.me}'s saved answers? Your unsaved taps will be replaced.`))) { pickMine(); renderPlan(); toast(`Loaded ${state.me}'s answers.`); }
        else if (!exists) { if (!state.dirty) state.mine = { days: {}, votes: {}, note: "" }; renderPlan(); }
      });
    }
    app.querySelectorAll("[data-fill]").forEach((b) => (b.onclick = () => {
      if (!state.me.trim()) { toast("Type your name first.", true); $("#myName").focus(); return; }
      const how = b.dataset.fill; const days = range(state.plan.start, state.plan.end);
      state.mine.days = {};
      if (how !== "clear") days.forEach((d) => { const w = isWeekend(d); state.mine.days[d] = how === "all" ? "y" : how === "weekdays" ? (w ? "n" : "y") : (w ? "y" : "n"); });
      state.dirty = true; renderPlan();
    }));
    app.querySelectorAll("[data-vote]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.vote, v = b.dataset.v;
      state.mine.votes[id] = state.mine.votes[id] === v ? undefined : v;
      if (!state.mine.votes[id]) delete state.mine.votes[id];
      state.dirty = true; renderPlan();
    }));
    const note = $("#myNote"); if (note) note.oninput = () => { state.mine.note = note.value; state.dirty = true; };
    const save = $("#saveMine");
    if (save) save.onclick = async () => {
      if (!state.me.trim()) { toast("Type your name first.", true); $("#myName").focus(); return; }
      save.disabled = true; save.textContent = "Saving…";
      try {
        const data = await apiPost({ action: "respond", plan: state.plan.id, name: state.me.trim(), days: state.mine.days, votes: state.mine.votes, note: state.mine.note });
        state.responses = data.responses || state.responses; state.dirty = false; state.view = "group";
        renderPlan(); toast("Saved. Thanks!");
      } catch (e) { toast("Couldn't save: " + e.message, true); save.disabled = false; save.textContent = "Save my availability"; }
    };
    const del = $("#delMine");
    if (del) del.onclick = async () => {
      if (!confirm(`Remove ${state.me}'s response from this plan?`)) return;
      try {
        const data = await apiPost({ action: "deleteResponse", plan: state.plan.id, name: state.me.trim() });
        state.responses = data.responses || []; pickMine(); state.view = "group"; renderPlan(); toast("Response removed.");
      } catch (e) { toast("Couldn't remove: " + e.message, true); }
    };
    app.querySelectorAll("[data-person]").forEach((b) => (b.onclick = () => {
      state.me = b.dataset.person; pickMine(); state.view = "me"; renderPlan();
      $("#myName").scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    const wl = $("#winLen"); if (wl) wl.onchange = () => { state.winLen = +wl.value; renderPlan(); };
    bindPlanForm(state.plan);
  }

  window.addEventListener("beforeunload", (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
  route();
})();
