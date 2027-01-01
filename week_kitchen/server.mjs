// Week Kitchen server: serves the page and a tiny JSON-file API over a data folder.
// No dependencies. Everything personal lives in DATA_DIR, never in this repo:
//   DATA_DIR/settings.json      { title, accent, tagline, kid, scoop }
//   DATA_DIR/week.json          the current week plan
//   DATA_DIR/shop.json          the shared shopping list state for that week
//   DATA_DIR/timers.json        running kitchen timers (so they outlive a reload)
//   DATA_DIR/walmart.json       shopping-list item -> the Walmart product actually bought
//   DATA_DIR/recipes/<id>.json  one recipe per file
import http from "node:http";
import fs from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import os from "node:os";

const HERE = path.dirname(fileURLToPath(import.meta.url));
function options() {
  try { return JSON.parse(readFileSync("/data/options.json", "utf8")); } catch { return {}; }
}
const OPT = options();
const DATA_DIR = process.env.DATA_DIR || OPT.data_dir || "/share/recipes";
const PORT = +(process.env.PORT || 8099);
// Ingress traffic always arrives from the Supervisor's proxy. Anything else is refused,
// so the app has no open port and no login of its own: HA's login is the login.
const INGRESS_ONLY = process.env.INGRESS_ONLY !== "0";
const INGRESS_IP = "172.30.32.2";
const RECIPES = path.join(DATA_DIR, "recipes");
const WEEK = path.join(DATA_DIR, "week.json");
const SETTINGS = path.join(DATA_DIR, "settings.json");
const SHOP = path.join(DATA_DIR, "shop.json");
const TIMERS = path.join(DATA_DIR, "timers.json");
const WALMART = path.join(DATA_DIR, "walmart.json");
const GROCERY = path.join(DATA_DIR, "grocery.json");
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_BODY = 256 * 1024;

// Home Assistant API (homeassistant_api: true gives the app SUPERVISOR_TOKEN). Optional:
// without it timers still ring on the page, there is just no push and no sensor.
// The base image's s6 /init can start CMD without the container environment, so the token
// is also read from where s6 keeps it.
function supervisorToken() {
  if (process.env.SUPERVISOR_TOKEN) return process.env.SUPERVISOR_TOKEN;
  try { return readFileSync("/run/s6/container_environment/SUPERVISOR_TOKEN", "utf8").trim(); } catch { return ""; }
}
const SUP_TOKEN = process.env.HA_API ? "" : supervisorToken();
const HA_API = process.env.HA_API || (SUP_TOKEN ? "http://supervisor/core/api" : "");
const HA_TOKEN = process.env.HA_TOKEN || SUP_TOKEN;
// timer_notify entries: "notify_service" (always) or "who=notify_service" (only timers that
// person started; who is matched against the HA user's login name, display name or id), or
// "tablet=notify_service" (timers started on a tablet: a shared screen is signed in as one person).
const TIMER_NOTIFY = (process.env.TIMER_NOTIFY ? process.env.TIMER_NOTIFY.split(",") : OPT.timer_notify || [])
  .map(s => String(s).trim()).filter(Boolean)
  .map(s => { const i = s.indexOf("="); return i < 0 ? { who: null, svc: s } : { who: s.slice(0, i).trim().toLowerCase(), svc: s.slice(i + 1).trim() }; })
  .map(e => ({ ...e, svc: e.svc.replace(/^notify\./, "") }))
  .filter(e => /^[a-z0-9_]+$/.test(e.svc));
const TONIGHT_SENSOR = OPT.tonight_sensor === false || process.env.TONIGHT_SENSOR === "0" ? null : "sensor.week_kitchen_tonight";

// A to-do list in Home Assistant to keep in step with the shopping list ("" = none).
const LIST_ENTITY = (v => /^todo\.[a-z0-9_]+$/.test(v) && HA_API ? v : null)(String(process.env.GROCERY_LIST || OPT.grocery_list || "").trim());

const PAGE = readFileSync(path.join(HERE, "www", "index.html"));
const DISH_JS = readFileSync(path.join(HERE, "www", "dish.js"));
const LIST_JS = readFileSync(path.join(HERE, "www", "list.js"));
// The page's own dish renderer, run here too, so the dashboard sensors carry the exact
// picture the app draws. A new shape in dish.js needs no other change anywhere.
const DISH = (() => {
  try {
    const ctx = vm.createContext({ esc: s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])) });
    vm.runInContext(DISH_JS.toString("utf8"), ctx, { filename: "dish.js", timeout: 2000 });
    return typeof ctx.dish === "function" ? ctx.dish : null;
  } catch (e) { console.error("dish.js", e.message); return null; }
})();

async function readJSON(file) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
// Write to a temp file beside the target, then rename: a reader never sees half a file.
async function writeText(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp-" + process.pid + "-" + crypto.randomBytes(3).toString("hex");
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, file);
}
async function writeJSON(file, obj) {
  const text = JSON.stringify(obj, null, 2) + "\n";
  await writeText(file, text);
  if (DOCS.includes(file)) keepCopy(file, text);
}
// One writer at a time. Two phones ticking the list in the same second must both land.
let chain = Promise.resolve();
const serial = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

/* ---------- the files the app writes are never written over blind ----------
   The plan, the list, the products, the grocery memory and the timers each keep a copy of
   their last good contents in backup/. One that no longer parses (a slip in a hand edit, a
   file the share cut short) is shown from that copy and refuses every save; once it has sat
   still for HEAL_MS it is moved aside as backup/<name>.damaged-<time>.json and the copy goes
   back in its place. With no copy it is still only moved aside, never overwritten. */
const DOCS = [WEEK, SHOP, WALMART, GROCERY, TIMERS];
const BACKUP = path.join(DATA_DIR, "backup"), HEAL_MS = +process.env.HEAL_MS || 10e3;
const copyOf = file => path.join(BACKUP, path.basename(file));
const kept = {}, copying = {}, restored = {};
function keepCopy(file, text) {
  if (kept[file] === text) return;
  kept[file] = text;
  copying[file] = (copying[file] || Promise.resolve()).then(() => writeText(copyOf(file), text))
    .catch(e => { if (kept[file] === text) delete kept[file]; console.error(new Date().toISOString(), "backup", path.basename(file), e.message); });
}
// null = no such file. A damaged one throws, so a save built on it is refused, not written.
async function readDoc(file) {
  let text;
  try { text = await fs.readFile(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  let doc = null; try { doc = JSON.parse(text); } catch {}
  if (isObj(doc)) { keepCopy(file, text); return doc; }
  setTimeout(() => heal(file).catch(e => console.error("heal", e.message)), 0);
  throw Object.assign(new Error("damaged_" + path.basename(file, ".json")), { code: 503 });
}
// For looking only: what the file says, else the last good copy of it.
async function seeDoc(file) {
  try { return await readDoc(file); }
  catch (e) { const c = await readJSON(copyOf(file)).catch(() => null); return isObj(c) ? c : null; }
}
const heal = file => serial(async () => {
  const st = await fs.stat(file).catch(() => null);
  if (!st || Date.now() - st.mtimeMs < HEAL_MS) return;      // someone may still be writing it
  const text = await fs.readFile(file, "utf8");
  try { if (isObj(JSON.parse(text))) return; } catch {}
  await copying[file];
  const copy = await fs.readFile(copyOf(file), "utf8").catch(() => null), name = path.basename(file, ".json");
  let good = false; try { good = isObj(JSON.parse(copy)); } catch {}
  await fs.mkdir(BACKUP, { recursive: true });
  await fs.rename(file, path.join(BACKUP, name + ".damaged-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json"));
  if (good) await writeText(file, copy);
  restored[name] = { at: Date.now(), copy: good };
  console.error(new Date().toISOString(), name + ".json was damaged:", good ? "last good copy put back" : "set aside, no copy to put back");
});

async function tag(f) { try { const s = await fs.stat(f); return s.mtimeMs + ":" + s.size; } catch { return "-"; } }

// The revision is a fingerprint of every file's mtime+size. SMB mounts do not deliver
// inotify events for changes made by another machine, so the client polls this instead.
async function revision() {
  const parts = [];
  for (const f of [WEEK, SETTINGS, SHOP, TIMERS, WALMART, GROCERY]) parts.push(f + (await tag(f)));
  try {
    for (const n of (await fs.readdir(RECIPES)).sort()) {
      if (!n.endsWith(".json")) continue;
      parts.push(n + (await tag(path.join(RECIPES, n))));
    }
  } catch { parts.push("recipes-"); }
  parts.push("grocery" + groceryOk);
  let h = 2166136261;
  for (const ch of parts.join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

async function loadRecipes() {
  const recipes = {}, bad = [];
  let names = [];
  try { names = await fs.readdir(RECIPES); } catch {}
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    const id = n.slice(0, -5);
    if (!ID.test(id)) continue;
    try { recipes[id] = { ...(await readJSON(path.join(RECIPES, n))), id }; }
    catch { bad.push(n); }   // a half-edited file must not take the whole box down
  }
  return { recipes, bad };
}

async function state() {
  if (!existsSync(DATA_DIR)) return { ok: false, error: "data_dir_missing", dataDir: DATA_DIR };
  await sweepWeek().catch(e => console.error("sweep", e.message));
  const { recipes, bad } = await loadRecipes();
  return { ok: true, rev: await revision(), weekRev: await tag(WEEK), now: Date.now(), recipes,
           week: await seeDoc(WEEK), shop: await seeDoc(SHOP),
           grocery: await groceryState(),
           walmart: await seeDoc(WALMART), restored: Object.entries(restored).filter(([, r]) => Date.now() - r.at < 864e5).map(([name, r]) => ({ name, ...r })),
           timers: timers.list, push: TIMER_NOTIFY.length > 0 && !!HA_API,
           settings: (await readJSON(SETTINGS).catch(() => null)) || {}, bad };
}

function send(res, code, body, type = "application/json") {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  res.writeHead(code, { "content-type": type, "cache-control": "no-store", "content-length": buf.length });
  res.end(buf);
}
function body(req) {
  return new Promise((ok, fail) => {
    let n = 0; const chunks = [];
    req.on("data", c => { n += c.length; if (n > MAX_BODY) { fail(new Error("too_large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { fail(new Error("bad_json")); } });
    req.on("error", fail);
  });
}
const isObj = v => v && typeof v === "object" && !Array.isArray(v);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// Only these recipe fields may be changed from the page. Recipes themselves are
// authored as files; the page only records what happened in the kitchen.
const PAGE_FIELDS = new Set(["loved", "lastCooked"]);

/* ---------- shopping list: shared by everyone, applied as operations ----------
   Each tap is sent as one small operation and applied to the current file, so two people
   ticking items at once both land; nothing is a whole-list overwrite. The file belongs to
   one list (week = "rolling"; an older file keyed to a week's start date starts fresh). `through`
   is the last day being shopped for: tapping a day sets it and drops per-meal picks of dated meals. */
async function shopOp(op) {
  if (!isObj(op) || typeof op.week !== "string" || op.week.length > 20) throw Object.assign(new Error("bad_shop"), { code: 400 });
  return serial(async () => {
    let s = await readDoc(SHOP);
    if (!isObj(s) || s.week !== op.week) s = { week: op.week, pick: {}, checks: [] };
    if (!isObj(s.pick)) s.pick = {};
    const checks = new Set(Array.isArray(s.checks) ? s.checks : []);
    const key = typeof op.key === "string" ? op.key.slice(0, 120) : null;
    if (!isObj(s.bought)) s.bought = {};
    if (op.op === "check" && key) { delete s.bought[key]; op.on ? checks.add(key) : checks.delete(key); }
    else if (op.op === "pick" && Array.isArray(op.keys) && op.keys.length && op.keys.length <= 20 && op.keys.every(k => typeof k === "string" && k.length <= 120))
      op.keys.forEach(k => { s.pick[k] = !!op.on; });
    else if (op.op === "pick" && key) s.pick[key] = !!op.on;
    else if (op.op === "clear") {
      checks.clear(); s.bought = {};
      // A hand-added thing that was bought is finished with; "uncheck all" must not ask for it again.
      if (LIST_ENTITY) { const g = await groceryDoc(); for (const [k, b] of Object.entries(g.items)) if (b.hand && b.done) delete g.items[k]; await writeJSON(GROCERY, g); }
    }
    else if (op.op === "through" && typeof op.iso === "string" && ISO.test(op.iso)) {
      s.through = op.iso;
      for (const k of Object.keys(s.pick)) if (/^\d{4}-/.test(k)) delete s.pick[k];
    }
    else throw Object.assign(new Error("bad_shop"), { code: 400 });
    s.checks = [...checks];
    await settleShop(s).catch(e => console.error(new Date().toISOString(), "shop", e.message));
    s.updated = new Date().toISOString();
    await writeJSON(SHOP, s);
    return s;
  });
}
/* A tick is for the meals it was bought for: `bought` holds, per item, how many of each recipe's
   planned nights it covers. A meal planned later that needs the item again is not covered, so the
   item comes back unticked (list.js then asks for the new meal's amount only). A night that has
   passed gives its cover up; one still waiting under "Not made" keeps it, its food is in the house.
   Pantry basics are only "have it", so a tick there stays while anything needs them. */
function settle(s, lines, counts, hand) {
  const checks = new Set(Array.isArray(s.checks) ? s.checks : []), bought = isObj(s.bought) ? s.bought : {}, by = {};
  for (const l of lines) by[l.key] = l;
  for (const k of Object.keys(bought)) {
    if (!isObj(bought[k])) { delete bought[k]; continue; }
    for (const id of Object.keys(bought[k])) { const n = Math.min(bought[k][id], counts[id] || 0); if (n > 0) bought[k][id] = n; else delete bought[k][id]; }
  }
  for (const k of [...checks]) if (!by[k]) { if (hand.has(k)) bought[k] ||= {}; else checks.delete(k); }
  for (const l of lines) {
    if (l.sec === "Check the pantry") continue;
    if (checks.has(l.key) && !bought[l.key]) bought[l.key] = { ...l.need };
    const b = bought[l.key];
    if (b) Object.entries(l.need).every(([id, n]) => (b[id] || 0) >= n) ? checks.add(l.key) : checks.delete(l.key);
  }
  for (const k of Object.keys(bought)) if (!checks.has(k) && !Object.keys(bought[k]).length) delete bought[k];
  s.checks = [...checks]; s.bought = bought;
}
async function settleShop(s) {
  if (!LISTER) return;
  const lines = await planLines(s), g = LIST_ENTITY ? await groceryDoc() : { items: {} };
  settle(s, lines, await planCounts(), new Set(Object.keys(g.items).filter(k => g.items[k].hand)));
}
// After the plan changed. Call it inside the writer.
async function resettle() {
  const s = await readDoc(SHOP);
  if (!isObj(s)) return null;
  const was = JSON.stringify([s.checks, s.bought]);
  await settleShop(s);
  if (JSON.stringify([s.checks, s.bought]) !== was) await writeJSON(SHOP, s);
  return s;
}

/* ---------- Walmart item map: one shopping-list key -> the product actually bought ----------
   { link?, items: { "<key>": { id, name?, img?, price?, per?: { "<unit>|each": size }, qty?,
                                options?: [{ id, name, img, price, out }] } | { skip: true, options? } } }
   The page sends one key at a time; the file is also fine to edit by hand. An id is the number
   at the end of a walmart.com/ip/... link, so a pasted link is accepted and the number kept.
   `options` are the products to choose between; choosing one never loses the others. */
function walmartId(v) {
  const t = String(v ?? "").trim();
  const m = t.match(/\/ip\/(?:[^/?#]*\/)?(\d{4,15})(?:[/?#]|$)/) || t.match(/^(\d{4,15})$/);
  return m ? m[1] : null;
}
const WM_IMG = /^https:\/\/i\d\.walmartimages\.com\/[^\s"'<>]{1,300}$/;
const wmText = v => typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined;
const wmImg = v => typeof v === "string" && WM_IMG.test(v) ? v : undefined;
const wmPrice = v => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 10000 ? Math.round(v * 100) / 100 : undefined;
async function walmartOp(op) {
  const key = isObj(op) && typeof op.key === "string" ? op.key.trim().slice(0, 120) : "";
  if (!key) throw Object.assign(new Error("bad_walmart"), { code: 400 });
  return serial(async () => {
    let w = await readDoc(WALMART);
    if (!isObj(w)) w = {};
    if (!isObj(w.items)) w.items = {};
    const old = isObj(w.items[key]) ? w.items[key] : {};
    const options = Array.isArray(old.options) ? old.options.filter(o => isObj(o) && walmartId(o.id)) : [];
    // The product being replaced stays a choice, so going back to it is one tap.
    if (walmartId(old.id) && !options.some(o => String(o.id) === walmartId(old.id)))
      options.unshift(Object.fromEntries(Object.entries({ id: walmartId(old.id), name: old.name, img: old.img, price: old.price }).filter(([, v]) => v !== undefined)));
    if (op.remove) delete w.items[key];
    else if (op.skip) w.items[key] = options.length ? { skip: true, options } : { skip: true };
    else {
      const id = walmartId(op.id);
      if (!id) throw Object.assign(new Error("bad_walmart_id"), { code: 400 });
      const known = options.find(o => String(o.id) === id) || {};
      const e = { id, name: wmText(op.name) || known.name, img: wmImg(op.img) || known.img, price: wmPrice(op.price) ?? known.price };
      if (old.id === id) { if (old.per) e.per = old.per; if (old.qty) e.qty = old.qty; e.name = e.name || old.name; e.img = e.img || old.img; }
      if (!options.some(o => String(o.id) === id))
        options.unshift(Object.fromEntries(Object.entries({ id, name: e.name, img: e.img, price: e.price }).filter(([, v]) => v !== undefined)));
      const out = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined));
      if (options.length) out.options = options.slice(0, 12);
      w.items[key] = out;
    }
    w.updated = new Date().toISOString();
    await writeJSON(WALMART, w);
    return w;
  });
}

/* ---------- timers: held by the server so they outlive a reload or a locked phone ---------- */
const timers = { list: [], read: false };
// The share may not be up when the app starts, so this is tried again on every tick until it has
// been read once; timers started meanwhile are kept beside the ones in the file.
async function loadTimers() {
  if (timers.read || !existsSync(DATA_DIR)) return;
  const t = await readDoc(TIMERS);
  if (timers.read) return;
  const old = isObj(t) && Array.isArray(t.list) ? t.list.filter(x => isObj(x) && x.id && Number.isFinite(x.end)) : [];
  timers.list = [...old.filter(x => !timers.list.some(y => y.id === x.id)), ...timers.list];
  timers.read = true;
}
// Not written until the file has been read: that would forget what is still running in it.
const saveTimers = async () => { await loadTimers().catch(() => {}); if (timers.read) await writeJSON(TIMERS, { list: timers.list }); };
function who(req) {
  const h = k => { const v = req.headers[k]; return v ? String(v) : ""; };
  return { id: h("x-remote-user-id"), name: h("x-remote-user-name"), display: h("x-remote-user-display-name") };
}
async function ha(method, p, data) {
  if (!HA_API) return null;
  const r = await fetch(HA_API + p, { method, headers: { authorization: "Bearer " + HA_TOKEN, "content-type": "application/json" },
                                      body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HA ${method} ${p} -> ${r.status}`);
  return r;
}
function targetsFor(t) {
  const names = [t.by && t.by.id, t.by && t.by.name, t.by && t.by.display, t.tablet && "tablet"].filter(Boolean).map(s => s.toLowerCase());
  return [...new Set(TIMER_NOTIFY.filter(e => !e.who || names.includes(e.who)).map(e => e.svc))];
}
// Sends for one timer are queued, each kind in its own line: a clear must not overtake its alert.
const sendQ = new Map();
function queued(key, fn) {
  const job = (sendQ.get(key) || Promise.resolve()).then(fn);
  sendQ.set(key, job);
  job.then(() => { if (sendQ.get(key) === job) sendQ.delete(key); });
}
const notifyTimer = (t, clear) => queued("alert-" + t.id, () => sendAlert(t, clear));
async function sendAlert(t, clear) {
  for (const svc of targetsFor(t)) {
    const data = clear ? { message: "clear_notification", data: { tag: "wk-" + t.id } }
      : { title: "⏰ Timer done", message: t.label,
          data: { tag: "wk-" + t.id, push: { "interruption-level": "time-sensitive", sound: "default" }, ttl: 0, priority: "high" } };
    try { await ha("POST", "/services/notify/" + svc, data); }
    catch (e) { console.error(new Date().toISOString(), "notify", svc, e.message); }
  }
}
// While a timer runs it is a Live Activity on the same phones: one push at the start and one per
// change, and the phone counts down by itself. It has its own tag, so ending it never takes the
// "Timer done" alert with it.
const PANEL = (h => /^[a-z0-9]+(-[a-z0-9]+)+$/.test(h) ? "/" + h.replace(/-/g, "_") : null)(process.env.PANEL_HOST || os.hostname());
function liveTimer(t, on) {
  const data = on ? { title: t.step || t.label || "Timer", message: "Kitchen timer",
      data: { tag: "wk-live-" + t.id, live_update: true, chronometer: true, when: Math.round(t.end / 1000),
              notification_icon: "mdi:chef-hat", notification_icon_color: "#F2A65A", ...(PANEL ? { url: PANEL } : {}) } }
    : { message: "clear_notification", data: { tag: "wk-live-" + t.id } };
  queued("live-" + t.id, () => Promise.all(targetsFor(t).map(svc =>
    ha("POST", "/services/notify/" + svc, data).catch(e => console.error(new Date().toISOString(), "live", svc, e.message)))));
}
async function tick() {
  if (!timers.read) await loadTimers();
  const now = Date.now(); let dirty = false;
  for (const t of timers.list) if (!t.rung && now >= t.end) { t.rung = now; dirty = true; notifyTimer(t, false); liveTimer(t, false); }
  const keep = timers.list.filter(t => !t.rung || now - t.rung < 3600e3);   // a forgotten ringing timer clears itself after an hour
  if (keep.length !== timers.list.length) { timers.list = keep; dirty = true; }
  if (dirty) await serial(saveTimers).catch(e => console.error("timers", e.message));
}

/* "Today" is the HOUSE's day, not the container's. The app image runs in UTC, so a plain
   new Date() rolled tonight over to tomorrow at 7 PM Eastern. HA's own time zone decides,
   read once from /api/config; TZ in the environment (tests) or the system clock is the fallback. */
let houseTZ = process.env.TZ || null, tzAsked = 0;
async function houseZone() {
  if (houseTZ || !HA_API || Date.now() - tzAsked < 600e3) return houseTZ;
  tzAsked = Date.now();
  try { const c = await (await ha("GET", "/config")).json(); if (c && c.time_zone) houseTZ = c.time_zone; }
  catch (e) { console.error(new Date().toISOString(), "config", e.message); }
  return houseTZ;
}
function isoIn(tz, ms) {
  const d = new Date(ms == null ? Date.now() : ms);
  // formatToParts, not format: the app image's Node has small ICU, where "en-CA" falls back
  // to en-US and formats 12/01/2026 — an ISO date assembled from parts is locale-proof.
  if (tz) { try { const p = {}; for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d)) p[x.type] = x.value;
    if (/^\d{4}$/.test(p.year) && /^\d{2}$/.test(p.month) && /^\d{2}$/.test(p.day)) return p.year + "-" + p.month + "-" + p.day; } catch {} }
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
const addDays = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dishSvg(r, uid) {
  if (!DISH || !r || !isObj(r.art)) return null;
  try { const svg = DISH(r, { uid }); return typeof svg === "string" && svg.length < 14000 ? svg.replace(/\s*\n\s*/g, " ") : null; }
  catch (e) { console.error("dish", r.id, e.message); return null; }
}

/* ---------- the plan is a rolling seven days ----------
   There are no weeks to start. week.json holds dated nights, batch cooks (iso null) and two
   lists the page reads but the server keeps: `past` (what each of the last seven days held,
   so an empty day can offer "same as last Tuesday") and `notmade` (meals whose day went by
   without anyone opening them in cook mode or tapping "We made this"; they wait under Anytime
   to be dropped onto another day, and clear themselves seven days after their date). Once a
   night's date is behind the house's today it leaves the calendar: into `past`, and into
   `notmade` unless it was made. Written to the file once, by the one writer, so the page,
   the sensors and the list never disagree. */
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const utcDay = iso => new Date(iso + "T12:00:00Z");
const KEEP_DAYS = 7;
function swept(week, today, cookedOn) {
  if (!isObj(week) || !Array.isArray(week.nights)) return null;
  const cutoff = addDays(today, -KEEP_DAYS), dated = x => isObj(x) && ISO_DAY.test(x.iso || "") && ID.test(x.recipe || "");
  const past0 = Array.isArray(week.past) ? week.past : [], nm0 = Array.isArray(week.notmade) ? week.notmade : [];
  const past = past0.filter(x => dated(x) && x.iso >= cutoff), notmade = nm0.filter(x => dated(x) && x.iso >= cutoff);
  let changed = past.length !== past0.length || notmade.length !== nm0.length;   // nothing to move: leave the file alone
  const nights = [];
  for (const n of week.nights) {
    if (!dated(n) || n.iso >= today) { nights.push(n); continue; }
    changed = true;
    const made = (n.opened || "") >= n.iso || (cookedOn(n.recipe) || "") >= n.iso;
    if (n.iso < cutoff) continue;
    if (!past.some(x => x.iso === n.iso)) past.push({ recipe: n.recipe, iso: n.iso, made });
    if (!made && !notmade.some(x => x.recipe === n.recipe)) notmade.push({ recipe: n.recipe, iso: n.iso });
  }
  if (!changed) return null;
  const { start, rolledFrom, ...rest } = week;
  return { ...rest, rolling: 1, label: "Next 7 days", nights, notmade, past: past.sort((x, y) => x.iso.localeCompare(y.iso)) };
}
async function lastCookedMap() {
  const memo = {};
  return async id => (id in memo ? memo[id] : (memo[id] = ((await readJSON(path.join(RECIPES, id + ".json")).catch(() => null)) || {}).lastCooked || null));
}
async function sweepWeek() {
  if (!existsSync(DATA_DIR)) return false;
  const today = isoIn(await houseZone());
  return serial(async () => {
    const week = await readDoc(WEEK).catch(() => null);
    if (!isObj(week) || !Array.isArray(week.nights)) return false;
    const look = await lastCookedMap(), cooked = {};
    for (const n of week.nights) if (isObj(n) && ID.test(n.recipe || "") && ISO_DAY.test(n.iso || "") && n.iso < today) cooked[n.recipe] = await look(n.recipe);
    const next = swept(week, today, id => cooked[id]);
    if (!next) return false;
    await writeJSON(WEEK, next);
    await resettle().catch(e => console.error(new Date().toISOString(), "shop", e.message));
    console.log(new Date().toISOString(), "swept to", today, "-", next.notmade.length, "not made");
    return true;
  });
}

/* Opening a meal in cook mode is what "made" means. The page names the recipe and the date
   it was opened for (the tab it came from); with no date, tonight's. Looking at a recipe before
   its day is reading it, not making it, so only tonight's meal can be marked. */
async function markOpened(recipe, iso) {
  const today = isoIn(await houseZone());
  return serial(async () => {
    if (iso && iso !== today) return false;
    const week = await readDoc(WEEK);
    if (!isObj(week) || !Array.isArray(week.nights)) return false;
    const n = week.nights.find(x => isObj(x) && x.recipe === recipe && x.iso === today);
    if (!n || n.opened === today) return false;
    n.opened = today;
    await writeJSON(WEEK, week);
    return true;
  });
}

/* ---------- the house grocery list ----------
   One list, two doors: what the plan needs is put on a Home Assistant to-do list (so it is in
   the grocery app and on every phone), and what people add there by hand joins the shopping
   list and the Walmart order. A tick on either side is a tick on both.

   grocery.json remembers what both sides last agreed on, one entry per list key:
     { name, done, hand, seen, at }
   `hand` = a person put it there, so it is theirs: it is ticked off here, never deleted.
   `seen` = it has shown up on the to-do list since we added it.
   Whichever side differs from that memory is the side that changed. A to-do list may drop a
   finished item instead of marking it, so an entry missing from two reads in a row counts as
   done; when EVERY entry goes missing at once that is more likely a list that failed to load,
   and it takes ten. */
const GROCERY_MS = +process.env.GROCERY_MS || 30e3;
const HAND_KEEP = 12 * 36e5;                               // a bought hand item stays, ticked, this long
const SETTLE = +process.env.GROCERY_SETTLE || 120e3;       // the list may lag our own write by this much
let groceryOk = null, grocBusy = false, grocAgain = false;
const grocMiss = {}, grocPushed = {};
const LISTER = (() => {
  try {
    const ctx = vm.createContext({ LIB: {} });
    vm.runInContext(LIST_JS.toString("utf8"), ctx, { filename: "list.js", timeout: 2000 });
    return ctx;
  } catch (e) { console.error("list.js", e.message); return null; }
})();
const listKey = name => LISTER ? LISTER.parseIng(String(name)).key : "";
async function groceryDoc() {
  const g = await readDoc(GROCERY);   // a failed read throws: an empty memory would undo everyone's ticks
  return isObj(g) && isObj(g.items) ? g : { items: {} };
}
async function groceryState() {
  if (!LIST_ENTITY) return null;
  return { ok: groceryOk !== false, items: Object.values((await groceryDoc().catch(() => ({ items: {} }))).items).filter(b => b.hand).map(b => b.name) };
}
async function groceryAdd(o) {
  const name = isObj(o) && typeof o.name === "string" ? o.name.replace(/\s+/g, " ").trim().slice(0, 80) : "", key = listKey(name);
  if (!key) throw Object.assign(new Error("bad_item"), { code: 400 });
  return serial(async () => {
    const g = await groceryDoc(), b = g.items[key];
    if (b && !b.done) b.hand = true;                       // already on it
    else g.items[key] = { name, done: false, hand: true, seen: false, at: Date.now() };
    const s = await readDoc(SHOP);                         // asked for again: it is not in the cart
    if (isObj(s) && Array.isArray(s.checks) && s.checks.includes(key)) { s.checks = s.checks.filter(k => k !== key); if (isObj(s.bought)) delete s.bought[key]; await writeJSON(SHOP, s); }
    await writeJSON(GROCERY, g);
  });
}
// What the plan needs right now, by the page's own rules (picked meals, next seven days).
async function planLines(shop) {
  const week = await readDoc(WEEK), today = isoIn(await houseZone()), end = addDays(today, 6);
  const pick = isObj(shop) && isObj(shop.pick) ? shop.pick : {}, lib = {}, ids = [];
  for (const n of (week && Array.isArray(week.nights) ? week.nights : [])) {
    if (!isObj(n) || !ID.test(n.recipe || "")) continue;
    if (n.iso && (n.iso < today || n.iso > end)) continue;
    const k = (n.iso || "any") + ":" + n.recipe;
    if (k in pick && !pick[k]) continue;
    const r = await readJSON(path.join(RECIPES, n.recipe + ".json"));
    if (r) { lib[n.recipe] = { ...r, ing: Array.isArray(r.ing) ? r.ing : [] }; ids.push(n.recipe); }   // a meal planned twice is bought twice
  }
  LISTER.LIB = lib;
  return LISTER.buildList(ids);
}
// How many of each recipe the house still has ahead of it, "Not made" ones included.
async function planCounts() {
  const week = await readDoc(WEEK), today = isoIn(await houseZone()), out = {};
  if (!isObj(week)) return out;
  for (const n of Array.isArray(week.nights) ? week.nights : []) if (isObj(n) && (!n.iso || n.iso >= today)) out[n.recipe] = (out[n.recipe] || 0) + 1;
  for (const n of Array.isArray(week.notmade) ? week.notmade : []) if (isObj(n)) out[n.recipe] = (out[n.recipe] || 0) + 1;
  return out;
}
function reconcile(g, shop, lines, remote, now) {
  const checks = new Set(Array.isArray(shop.checks) ? shop.checks : []), acts = [], open = {}, closed = {};
  const untick = k => { checks.delete(k); if (isObj(shop.bought)) delete shop.bought[k]; };   // wanted again in full
  for (const it of remote) { const k = listKey(it.summary); if (k) ((it.status === "completed" ? closed : open)[k] ||= []).push(it); }
  const want = {}, onList = new Set();
  for (const l of lines) { onList.add(l.key); if (l.sec !== "Check the pantry") want[l.key] = l; }
  const live = Object.entries(g.items).filter(([k, b]) => b.seen && !b.done);
  const allGone = live.length > 2 && live.every(([k]) => !open[k]);
  const add = (k, b) => { acts.push({ k, svc: "add_item", data: { item: b.name } }); b.seen = false; b.sent = now; b.at = now; };
  const finish = k => (open[k] || []).forEach(it => acts.push({ k, svc: "update_item", data: { item: it.uid || it.summary, status: "completed" } }));

  for (const k of Object.keys(open)) {
    const b = g.items[k];
    if (!b) g.items[k] = { name: open[k][0].summary, done: false, hand: true, seen: true, at: now };
    if (!b) untick(k);                                     // newly asked for by a person: not in the cart yet
  }
  for (const k of Object.keys(want)) if (!g.items[k]) {
    const b = g.items[k] = { name: want[k].name, done: checks.has(k), hand: false, seen: false, at: now };
    if (!b.done) add(k, b);
  }
  for (const [k, b] of Object.entries(g.items)) {
    const here = !!open[k], ticked = checks.has(k), quiet = now - (grocPushed[k] || 0) < SETTLE;
    if (!want[k] && !b.hand) {                             // the meal went: take back what we put there
      if (here && !b.done) open[k].forEach(it => acts.push({ k, svc: "remove_item", data: { item: it.uid || it.summary } }));
      if (!onList.has(k)) checks.delete(k);
      delete g.items[k]; delete grocMiss[k]; continue;
    }
    if (here && !b.done) b.seen = true;
    if (ticked !== b.done) {                               // changed here
      b.done = ticked; b.at = now; delete grocMiss[k];
      if (ticked) finish(k);
      else if (closed[k]) { acts.push({ k, svc: "update_item", data: { item: closed[k][0].uid || closed[k][0].summary, status: "needs_action" } }); b.seen = false; b.sent = now; }
      else if (!here) add(k, b);
      continue;
    }
    if (!b.done && !here) {
      if (!b.seen) { if (!b.sent || now - b.sent > SETTLE * 5) add(k, b); }   // not there yet: send it, and again if it never lands
      else if ((grocMiss[k] = (grocMiss[k] || 0) + 1) >= (allGone ? 10 : 2)) { b.done = true; b.at = now; checks.add(k); delete grocMiss[k]; }
    } else {
      delete grocMiss[k];
      if (b.done && here && !quiet) { b.done = false; b.seen = true; b.at = now; untick(k); }   // put back on the list there
    }
    if (b.done && b.hand && now - b.at > HAND_KEEP) {
      if (want[k]) b.hand = false; else { delete g.items[k]; checks.delete(k); }
    }
  }
  for (const k of [...checks]) if (!onList.has(k) && !g.items[k]) checks.delete(k);   // last week's ticks
  shop.checks = [...checks];
  return acts;
}
async function syncGrocery() {
  if (!LIST_ENTITY || !LISTER) return;
  if (grocBusy) { grocAgain = true; return; }
  grocBusy = true;
  try {
    const st = await (await ha("GET", "/states/" + LIST_ENTITY)).json();
    if (!st || !/^\d+$/.test(String(st.state))) throw new Error(LIST_ENTITY + " is " + (st && st.state));
    const got = await (await ha("POST", "/services/todo/get_items?return_response", { entity_id: LIST_ENTITY, status: ["needs_action", "completed"] })).json();
    const box = got && got.service_response && got.service_response[LIST_ENTITY];
    if (!box || !Array.isArray(box.items)) throw new Error("no items in the answer");
    const acts = await serial(async () => {
      const shop0 = await readDoc(SHOP), g = await groceryDoc();
      const shop = isObj(shop0) ? shop0 : { week: "rolling", pick: {}, checks: [] };
      const was = JSON.stringify([g, shop.checks || [], shop.bought]);
      const lines = await planLines(shop), counts = await planCounts();
      const even = () => settle(shop, lines, counts, new Set(Object.keys(g.items).filter(k => g.items[k].hand)));
      even();
      const a = reconcile(g, shop, lines, box.items.filter(i => i && typeof i.summary === "string"), Date.now());
      even();                                              // a tick made over there covers what is planned now
      if (JSON.stringify([g, shop.checks, shop.bought]) !== was) { await writeJSON(GROCERY, g); await writeJSON(SHOP, shop); }
      return a;
    });
    for (const a of acts) { grocPushed[a.k] = Date.now(); await ha("POST", "/services/todo/" + a.svc, { entity_id: LIST_ENTITY, ...a.data }); }
    if (acts.length) console.log(new Date().toISOString(), "grocery list:", acts.length, "change(s)");
    groceryOk = true;
  } catch (e) {
    if (groceryOk !== false) console.error(new Date().toISOString(), "grocery", e.message);
    groceryOk = false;
  } finally {
    grocBusy = false;
    if (grocAgain) { grocAgain = false; setTimeout(syncGrocery, 50); }
  }
}

/* ---------- the dinner sensors, for dashboards and briefs ----------
   sensor.week_kitchen_tonight and sensor.week_kitchen_tomorrow, each carrying its dish as
   finished SVG (`svg`) drawn by dish.js — one picture per sensor, so neither nears HA's
   16 KB attribute limit. Tonight also says whether it was made today and how many nights of
   the plan fall in the next seven days (0 = nothing planned, a real answer). */
const TOMORROW_SENSOR = TONIGHT_SENSOR ? "sensor.week_kitchen_tomorrow" : null;
const SENSOR_MS = +process.env.SENSOR_MS || 60e3;
const lastPush = {};
async function dishFor(night, uid) {
  const r = night && ID.test(night.recipe) ? await readJSON(path.join(RECIPES, night.recipe + ".json")).catch(() => null) : null;
  if (!r) return null;
  r.id = night.recipe;
  return { r, info: { recipe: night.recipe, name: String(r.name || night.recipe).slice(0, 120), short: r.short || null,
                      time: r.time || null, svg: dishSvg(r, uid) } };
}
// Only a 404 means forgotten: no answer, or an error while HA starts, says nothing about the sensor.
async function forgotten(entity) {
  const r = await fetch(HA_API + "/states/" + entity, { headers: { authorization: "Bearer " + HA_TOKEN }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (r && r.body) await r.body.cancel().catch(() => {});
  return !!r && r.status === 404;
}
async function post(entity, body) {
  const sig = JSON.stringify(body), last = lastPush[entity];
  // HA forgets an API-set state on restart, so an unchanged one is looked for on every round and
  // sent again once it is gone. The 10-minute re-post stays for when the look itself fails.
  if (last && last.sig === sig && Date.now() - last.at < 600e3 && !(await forgotten(entity))) return;
  await ha("POST", "/states/" + entity, body);
  lastPush[entity] = { sig, at: Date.now() };
}
async function pushTonight() {
  if (!HA_API || !TONIGHT_SENSOR || !existsSync(DATA_DIR)) return;
  try {
    await sweepWeek().catch(e => console.error("sweep", e.message));
    const tz = await houseZone(), today = isoIn(tz), tomorrow = addDays(today, 1), horizon = addDays(today, 7);
    const week = await seeDoc(WEEK);
    const nights = week && Array.isArray(week.nights) ? week.nights : [];
    const tonight = await dishFor(nights.find(n => n && n.iso === today), "wkd-tonight");
    const next = await dishFor(nights.find(n => n && n.iso === tomorrow), "wkd-tomorrow");
    const planned = nights.filter(n => n && ID.test(n.recipe || "") && ISO_DAY.test(n.iso || "") && n.iso >= today && n.iso < horizon).length;
    const t = tonight && tonight.info, m = next && next.info;
    await post(TONIGHT_SENSOR, { state: t ? t.name.slice(0, 250) : "Nothing planned",
      attributes: { friendly_name: "Tonight's dinner", icon: "mdi:silverware-fork-knife", recipe: t ? t.recipe : null,
                    short: t ? t.short : null, time: t ? t.time : null, svg: t ? t.svg : null,
                    cooked: !!(tonight && tonight.r.lastCooked === today),
                    tomorrow: m ? { recipe: m.recipe, name: m.name, short: m.short, time: m.time } : null,
                    planned, date: today, time_zone: tz || null, week: week && week.label || null } });
    await post(TOMORROW_SENSOR, { state: m ? m.name.slice(0, 250) : "Nothing planned",
      attributes: { friendly_name: "Tomorrow's dinner", icon: "mdi:silverware-fork-knife", recipe: m ? m.recipe : null,
                    short: m ? m.short : null, time: m ? m.time : null, svg: m ? m.svg : null, date: tomorrow } });
  } catch (e) { console.error(new Date().toISOString(), "sensor", e.message); }
}

async function handle(req, res) {
  const ip = (req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  if (INGRESS_ONLY && ip !== INGRESS_IP) return send(res, 403, { error: "ingress_only" });
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/\/+$/, "") || "/";

  if (req.method === "GET" && (p === "/" || p === "/index.html")) return send(res, 200, PAGE, "text/html; charset=utf-8");
  if (req.method === "GET" && p === "/list.js") return send(res, 200, LIST_JS, "text/javascript; charset=utf-8");
  if (req.method === "GET" && p === "/dish.js") return send(res, 200, DISH_JS, "text/javascript; charset=utf-8");
  if (req.method === "GET" && p === "/api/rev") return send(res, 200, { rev: existsSync(DATA_DIR) ? await revision() : null, now: Date.now() });
  if (req.method === "GET" && p === "/api/state") return send(res, 200, await state());
  if (req.method !== "GET" && !existsSync(DATA_DIR)) return send(res, 503, { error: "data_dir_missing" });

  // The week is the one document two people can rewrite wholesale, so it is the one that
  // refuses a stale write: the page must send the week.json revision its plan was built
  // from, and if the file moved since (the other phone saved, Claude edited it) the save is
  // refused with 409 and the page reloads the plan instead of overwriting it.
  if (req.method === "PUT" && p === "/api/week") {
    const doc = await body(req);
    if (!isObj(doc) || !Array.isArray(doc.nights) || !doc.nights.every(n => isObj(n) && typeof n.recipe === "string" && (n.iso == null || ISO.test(n.iso))))
      return send(res, 400, { error: "bad_week" });
    return serial(async () => {
      await readDoc(WEEK);                                   // damaged: refuse until the good copy is back
      const cur = await tag(WEEK);
      if (req.headers["x-base-week"] !== cur) return send(res, 409, { error: "stale", weekRev: cur });
      await writeJSON(WEEK, doc);
      const shop = await resettle().catch(e => { console.error(new Date().toISOString(), "shop", e.message); return null; });
      pushTonight();
      return send(res, 200, { ok: true, weekRev: await tag(WEEK), rev: await revision(), ...(shop ? { shop } : {}) });
    });
  }

  if (req.method === "POST" && p === "/api/week/opened") {
    const b = await body(req);
    if (!isObj(b) || !ID.test(b.recipe || "") || (b.iso != null && !ISO.test(b.iso))) return send(res, 400, { error: "bad_opened" });
    const did = await markOpened(b.recipe, b.iso || null);
    if (did) pushTonight();
    return send(res, 200, { ok: true, marked: did, weekRev: await tag(WEEK), rev: await revision() });
  }

  if (req.method === "POST" && p === "/api/shop") {
    const s = await shopOp(await body(req));
    syncGrocery();
    return send(res, 200, { ok: true, shop: s, rev: await revision() });
  }

  if (req.method === "POST" && p === "/api/grocery") {
    if (!LIST_ENTITY) return send(res, 404, { error: "no_list" });
    await groceryAdd(await body(req));
    syncGrocery();
    return send(res, 200, { ok: true, grocery: await groceryState(), shop: await seeDoc(SHOP), rev: await revision() });
  }

  if (req.method === "POST" && p === "/api/walmart") {
    const w = await walmartOp(await body(req));
    return send(res, 200, { ok: true, walmart: w, rev: await revision() });
  }

  if (req.method === "POST" && p === "/api/timers") {
    const b = await body(req);
    const sec = Math.round(+b.sec);
    if (!(sec > 0 && sec <= 24 * 3600) || typeof b.label !== "string") return send(res, 400, { error: "bad_timer" });
    const t = { id: crypto.randomBytes(5).toString("hex"), label: b.label.slice(0, 120), step: typeof b.step === "string" ? b.step.trim().slice(0, 120) : "", end: Date.now() + sec * 1000,
                key: typeof b.key === "string" ? b.key.slice(0, 120) : null, by: who(req), tablet: b.tablet === true, rung: 0 };
    await serial(async () => { timers.list.push(t); await saveTimers(); });
    liveTimer(t, true);
    return send(res, 200, { ok: true, timer: t, timers: timers.list, now: Date.now() });
  }
  const tm = p.match(/^\/api\/timers\/([a-f0-9]{10})$/);
  if (tm && (req.method === "POST" || req.method === "DELETE")) {
    const b = req.method === "POST" ? await body(req) : {};
    const t = timers.list.find(x => x.id === tm[1]);
    const wasRung = t && t.rung;
    if (!t) return send(res, 404, { error: "no_such_timer", timers: timers.list, now: Date.now() });
    await serial(async () => {
      if (req.method === "DELETE") timers.list = timers.list.filter(x => x !== t);
      else { const add = Math.round(+b.add); if (!(add > 0 && add <= 3600)) throw Object.assign(new Error("bad_timer"), { code: 400 });
             t.end = Math.max(t.end, Date.now()) + add * 1000; t.rung = 0; }
      await saveTimers();
    });
    if (wasRung) notifyTimer(t, true);   // take the push off the lock screen too
    if (req.method === "POST") liveTimer(t, true); else if (!wasRung) liveTimer(t, false);
    return send(res, 200, { ok: true, timers: timers.list, now: Date.now() });
  }

  const m = p.match(/^\/api\/recipes\/([^/]+)$/);
  if (m && req.method === "PATCH") {
    let id = ""; try { id = decodeURIComponent(m[1]); } catch {}
    if (!ID.test(id)) return send(res, 400, { error: "bad_id" });
    const patch = await body(req);
    if (!isObj(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !PAGE_FIELDS.has(k)))
      return send(res, 400, { error: "fields_not_allowed", allowed: [...PAGE_FIELDS] });
    if ("lastCooked" in patch && patch.lastCooked !== null && !ISO.test(patch.lastCooked)) return send(res, 400, { error: "bad_date" });
    if ("loved" in patch && typeof patch.loved !== "boolean") return send(res, 400, { error: "bad_loved" });
    const file = path.join(RECIPES, id + ".json");
    // A field merge, so it is safe against a stale view: it only ever touches its own fields.
    const out = await serial(async () => {
      const cur = await readJSON(file);
      if (!cur) return null;
      const next = { ...cur, ...patch };
      if (next.lastCooked === null) delete next.lastCooked;
      await writeJSON(file, next);
      return next;
    });
    if (!out) return send(res, 404, { error: "no_such_recipe" });
    if ("lastCooked" in patch) pushTonight();   // "We made this" shows on the dashboard now, not in a minute
    return send(res, 200, { ok: true, rev: await revision() });
  }
  send(res, 404, { error: "not_found" });
}

await loadTimers().catch(() => {});
setInterval(() => tick().catch(() => {}), 1000);
if (LIST_ENTITY) { setInterval(syncGrocery, GROCERY_MS); setTimeout(syncGrocery, Math.min(4000, GROCERY_MS)); }
setInterval(pushTonight, SENSOR_MS); setTimeout(pushTonight, 3000);

http.createServer((req, res) => {
  handle(req, res).catch(e => {
    console.error(new Date().toISOString(), req.method, req.url, e.message);
    if (!res.headersSent) send(res, e.code === 400 || e.code === 503 ? e.code : e.message === "too_large" ? 413 : e.message === "bad_json" ? 400 : 500, { error: e.message });
  });
}).listen(PORT, () => console.log(`Week Kitchen on :${PORT}, data in ${DATA_DIR}${existsSync(DATA_DIR) ? "" : " (NOT FOUND - is the network share mounted?)"}`
  + `; push ${TIMER_NOTIFY.length && HA_API ? TIMER_NOTIFY.length + " target(s)" : "off"}; sensor ${HA_API && TONIGHT_SENSOR ? "on" : "off"}`));
