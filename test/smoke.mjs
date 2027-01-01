// node test/smoke.mjs : boots the server on a throwaway data folder and exercises the API.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "week_kitchen");
let pass = 0, fail = 0;
// check() takes a BOOLEAN. Passing a function is a bug (it is always truthy), so refuse it.
function check(label, cond) {
  if (typeof cond === "function") throw new Error("check() given a function: " + label);
  if (cond) pass++; else { fail++; console.error("FAIL", label); }
}

check("sidebar panel is not admin-only", /^panel_admin: false$/m.test(fs.readFileSync(path.join(APP, "config.yaml"), "utf8")));
const page = fs.readFileSync(path.join(APP, "www/index.html"), "utf8");
check("page wires the file API", page.includes("DB=KitchenDB();"));
check("page no longer asks for window.claude", !page.includes("window.claude"));
check("page fetches relative URLs (ingress prefix)", !/fetch\("\//.test(page));
// Backticks in raw <style> text would end the surrounding template literals in the script.
check("asks HA for its properties when framed", page.includes('post({type:"home-assistant/subscribe-properties"})'));
check("0.17.0: the shared house bar is in, once, and the old bar, menu button and drawer are gone", page.split("/* house-nav v3 BEGIN").length === 2 && page.includes("/* house-nav v3 END */") && page.includes("window.PurdyHouse.bar({") && !/class="views"|placeMenu|MENU_BTN|data-hamenu/.test(page));
check("the bar carries the four pages, and the page pads by what it takes", page.includes('["cook","Tonight"],["library","Recipes"],["plan","Plan"],["shop","Shop"]') && page.includes("var(--house-b") && page.includes("var(--house-l"));
check("always takes HA's own bar away: the house bar has the way home and the menu", page.includes("want(true)") && page.includes('{type:"home-assistant/toggle-menu"}'));
check("every dish sits on its recipe's own colour, and the food keeps its own light", /const cloth=id=>/.test(page) && page.includes(".dish-svg{--panel:#fff"));
check("the plan is a week of rows and a chooser, and the old tray is gone", page.includes('data-pick="') && page.includes("function openPick(") && page.includes("function chooseMeal(") && !page.includes("ptray"));
check("the list and the Walmart order count every planned night of a meal", page.split("buildList(ids,handItems(),SHOPDOC&&SHOPDOC.bought)").length === 3 && !/new Set\(R\.filter\(r=>picked/.test(page));
check("a refresh waits for a held meal before it repaints", /for\(let n=0;drag&&n<200;n\+\+\)await/.test(page));
check("a plan save that fails is kept and tried again", /function pushPlan\(/.test(page) && /addEventListener\("online",[^)]*pushPlan|addEventListener\("online"/.test(page));
check("every inset past the skeleton reads HA's value first", page.split("\n").slice(1).join("\n").match(/(?<!,)env\(safe-area-inset-/g) === null);
check("no backtick in style blocks", [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].every(m => !m[1].includes("`")));
check("week save sends the week's own base revision", page.includes('"x-base-week":WEEKREV'));
check("shopping list no longer kept in localStorage", !page.includes("store.get(shopKey") && page.includes('fetch("api/shop"'));
check("the page marks itself busy while a timer is up, and says when it is a tablet", /if\(TIMERS\.length\)document\.documentElement\.dataset\.busy="timer"/.test(page) && /key,step,tablet:TABLET/.test(page));
check("timers are server-held", page.includes('timerCall("POST","api/timers"') && !/let timers=\[\]/.test(page));
check("wake lock is not behind a toggle", !page.includes("wantWake") && page.includes("releaseWake()"));
check("a pull applies the week before the recipes (else a refused plan rebuilds from itself)", page.indexOf("subs.week.forEach(s=>s[0](snapW(st)))") >= 0 && page.indexOf("subs.week.forEach(s=>s[0](snapW(st)))") < page.indexOf("subs.recipes.forEach(s=>s[0](snapR(st)))"));
check("oven hints name no particular food (they show on every recipe)", !/hint:"[^"]*(tots|sausage|eggs)/.test(page));
check("a step's own hint wins over the heat level's", page.includes("s.hint||(h?h.hint"));
check("page column can never grow wider than the screen", page.includes(".wrap{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr)"));
check("recipe page can mark a recipe made", page.includes("madeBtn(r.id)") && page.includes("data-made"));
// The shopping-list parser, run for real on lines like the ones that went wrong.
{ const listJs = fs.readFileSync(path.join(APP, "www", "list.js"), "utf8");
  const P = new Function(listJs + "\nreturn {buildList,sectionOf,parseIng};")();
  const LIBT = { m: { short: "M", ing: ["½ red bell pepper, diced", "1 cup full-fat oat milk", "4 large eggs", "Black pepper"] },
                 n: { short: "N", ing: ["⅓ cup plain oat milk", "1 large egg", "Pepper", "1 can (28 oz) diced tomatoes"] } };
  const L = new Function("LIB", listJs + "\nreturn buildList;")(LIBT)(["m", "n"]);
  const by = n => L.find(i => i.name.toLowerCase() === n.toLowerCase());
  check("red bell pepper is produce, not pantry", by("red bell pepper") && by("red bell pepper").sec === "Produce");
  check("plain pepper is still pantry", by("pepper") && by("pepper").sec === "Check the pantry");
  check("black pepper is still pantry", by("black pepper") && by("black pepper").sec === "Check the pantry");
  check("full-fat and plain oat milk merge into one line", L.filter(i => /oat milk/i.test(i.name)).length === 1 && by("oat milk") != null);
  check("5 eggs read as plural", by("large eggs") && by("large eggs").amt[""] === 5);
  const L2 = new Function("LIB", listJs + "\nreturn buildList;")({ v: { short: "V", ing: ["2 cups grated carrot and zucchini (about 2 carrots + 1 small zucchini)", "1 cup rice + 2 cups broth", "Salt; pepper"] } })(["v"]);
  check("a + inside brackets does not split the line", L2.some(i => /^grated carrot and zucchini$/i.test(i.name)) && !L2.some(i => /\(|\)/.test(i.name)));
  check("a + or ; outside brackets still splits", L2.some(i => /rice/i.test(i.name)) && L2.some(i => /broth/i.test(i.name)) && L2.some(i => /^salt$/i.test(i.name)) && L2.some(i => /^pepper$/i.test(i.name)));
  const L3 = new Function("LIB", listJs + "\nreturn buildList;")(LIBT)(["m"], ["Oat Milk", "Paper towels", "Black pepper", "12 bananas"]), b3 = n => L3.find(i => i.name.toLowerCase() === n);
  check("a hand item a meal also needs is one line", L3.filter(i => /oat milk/i.test(i.name)).length === 1 && L3.some(i => /oat milk/i.test(i.name) && i.hand && i.meals.size === 1));
  check("a hand item no meal needs gets its own line", b3("paper towels") && b3("paper towels").hand && !b3("paper towels").meals.size);
  check("a pantry basic asked for by hand is something to buy", b3("black pepper").sec !== "Check the pantry");
  const B = new Function("LIB", listJs + "\nreturn buildList;")(LIBT), two = B(["m", "m"], [], {}), one = B(["m"], [], {});
  check("a meal planned twice is bought twice", one.some(i => Object.values(i.amt).some(q => q > 0)) && one.every(i => Object.entries(i.amt).every(([u, q]) => Math.abs(two.find(x => x.key === i.key).amt[u] - 2 * q) < 1e-9)));
  check("asparagus and its neighbours are produce", ["1 bunch asparagus", "1 lb asparagus"].every(n => { const p = P.parseIng(n); return P.sectionOf(p.key, p.name) === "Produce"; }));
  check("bone-in, skin-on thighs are meat, not a thing called bone-in", (p => p.name === "Bone-in skin-on chicken thighs" && P.sectionOf(p.key, p.name) === "Meat & seafood")(P.parseIng("4 bone-in, skin-on chicken thighs (about 2 lb)")));
  void P; }
// The Walmart order pieces, run for real.
{ const a = page.indexOf("let WMDOC="), b = page.indexOf("async function wmOp");
  const W = new Function("esc", page.slice(a, b) + "\nreturn {wmId,wmName,wmQty,wmRows,wmCart,wmLink,wmOptions,set:d=>{WMDOC=d}};")(s => String(s));
  check("wmId reads a product link", W.wmId("https://www.walmart.com/ip/Great-Value-Oats/10315479?from=x") === "10315479" && W.wmId("10315479") === "10315479" && W.wmId("https://www.walmart.com/search?q=oats") === null);
  check("wmName reads the product name from the link", W.wmName("https://www.walmart.com/ip/Great-Value-Oats-42-oz/10315479") === "Great Value Oats 42 oz");
  check("24 eggs at 12 a carton is 2", W.wmQty({ amt: { "": 24 } }, { per: { each: 12 } }) === 2);
  check("5 eggs at 12 a carton is 1", W.wmQty({ amt: { "": 5 } }, { per: { each: 12 } }) === 1);
  check("no size reads as one", W.wmQty({ amt: { cup: 3 } }, {}) === 1 && W.wmQty({ amt: {} }, { per: { oz: 40 } }) === 1);
  check("a thing sold each is counted", W.wmQty({ amt: { "": 4 } }, { name: "Russet Baking Potatoes Whole Fresh Each" }) === 4 && W.wmQty({ amt: { "": 4 } }, { name: "Potatoes, 5 lb bag" }) === 1);
  check("a fixed qty wins", W.wmQty({ amt: { "": 24 } }, { qty: 3, per: { each: 12 } }) === 3);
  W.set({ items: { "oat milk": { id: "111111" }, "egg": { id: "222222", per: { each: 12 } }, "salt": { id: "333333" }, "tortilla": { skip: true },
                   "apple": { id: "444444" } } });
  const list = [{ key: "oat milk", sec: "Dairy & eggs", amt: { cup: 2 } }, { key: "egg", sec: "Dairy & eggs", amt: { "": 13 } },
                { key: "salt", sec: "Check the pantry", amt: {} }, { key: "tortilla", sec: "Bread & tortillas", amt: {} },
                { key: "lime", sec: "Produce", amt: { "": 2 } }, { key: "apple", sec: "Produce", amt: {} }];
  const none = { set: {}, qty: {} };
  let rows = W.wmRows(list, new Set(["apple"]), none);
  const on = rs => rs.filter(r => r.on).map(r => r.it.key).join();
  check("starts on: unticked, not pantry", on(rows) === "oat milk,egg,tortilla,lime");
  check("cart: on and matched", W.wmCart(rows).map(c => c.id + "x" + c.q).join() === "111111x1,222222x2");
  check("a not-at-Walmart line is never sent", !W.wmCart(rows).some(r => r.it.key === "tortilla"));
  rows = W.wmRows(list, new Set(["apple"]), { set: { "egg": false, "salt": true, "apple": true }, qty: { "oat milk": 3 } });
  check("unticking leaves a line out; the pantry and ticked items can be turned on", W.wmCart(rows).map(c => c.id + "x" + c.q).join() === "111111x3,333333x1,444444x1");
  check("one link carries every item and quantity", W.wmLink(W.wmCart(rows)) === "https://affil.walmart.com/cart/addToCart?items=111111|3,333333|1,444444|1");
  check("two list lines on one product add up", W.wmLink([{ id: "9999", q: 1 }, { id: "9999", q: 2 }]).endsWith("items=9999|3"));
  check("options put the chosen product in even if it was never in the list", W.wmOptions({ id: "5555", name: "X", options: [{ id: "6666" }] }).map(o => o.id).join() === "5555,6666");
  check("a skipped item still offers its options", W.wmOptions({ skip: true, options: [{ id: "6666" }] }).map(o => o.id).join() === "6666");
  W.set({ link: "https://www.walmart.com/x?i={items}", items: {} });
  check("the link template can be overridden from the file", W.wmLink([{ id: "9999", q: 1 }]) === "https://www.walmart.com/x?i=9999|1");
  check("the shop header opens the order sheet; the sheet sends", page.includes('if(e.target.closest("#wmOpen")){openWms();return}') && page.includes('id="wmSend" href="${cart.length?esc(wmLink(cart)):"#"}"'));
  check("0.13.1: each day in the shop-through bar shows its planned meal", page.includes('const ms=dayMeals(iso),on=ms.length>0&&ms.some(r=>picked(r,st)),nm=') && page.includes('<i class="tmd">${dish(r)}</i><em>${esc(r.short||r.name)}</em>'));
  check("0.13.2: a day is a toggle of its own meals, not a through-date", page.includes('shopOp({op:"pick",keys:ms.map(mealKey),on:td.getAttribute("aria-pressed")!=="true"})') && !page.includes('op:"through"') && !page.includes("shopThrough"));
  check("the day bar's meal box does not share the timer's class", !page.includes('<span class="tm" aria-hidden="true">'));
  check("the shop default is the next seven days, whatever an old through-date says", page.includes("(!r.iso||(r.iso>=todayISO()&&r.iso<=addD(todayISO(),6)))"));
  check("0.13.3: Anytime meals get their own slot in the day bar", page.includes('function dayMeals(iso){return iso==="any"?R.filter(r=>!r.iso):R.filter(r=>r.iso===iso)}') && page.includes('.concat(dayMeals("any").length?["any"]:[])'));
  check("0.13.3: with two or more Anytime meals, each can be picked on its own under the bar", page.includes('${dayMeals("any").length>1?`<div class="anypick"') && page.includes('<button class="mp" data-mp="${esc(mealKey(r))}" aria-pressed="${picked(r,st)}"><span class="mpthumb">'));
  check("the sheet is redrawn when the list is", page.includes("  if(WMS)drawWms();\n  $(\"#main\").dataset.listText="));
}


const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wk-"));
fs.mkdirSync(path.join(dir, "recipes"));
const recipe = { name: "Test Soup", short: "Soup", serves: 2, time: "10 min", gear: "Pot", ing: ["1 cup water"], steps: [{ h: "Boil", x: "Boil it.", heat: "H" }] };
fs.writeFileSync(path.join(dir, "recipes/soup.json"), JSON.stringify(recipe));
fs.writeFileSync(path.join(dir, "recipes/broken.json"), "{ not json");
fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ title: "Test", kid: "Kiddo" }));

const PORT = +process.env.SMOKE_PORT || 18000 + Math.floor(Math.random() * 1000);   // SMOKE_PORT: runs side by side need 10 ports each
const srv = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), INGRESS_ONLY: "0" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise(ok => srv.stdout.once("data", ok));
const u = p => `http://127.0.0.1:${PORT}${p}`;
const J = async (p, o) => { const r = await fetch(u(p), o); return { status: r.status, body: await r.json() }; };
const send = (method, p, data, rev) => J(p, { method, headers: { "content-type": "application/json", "x-base-rev": rev || "" }, body: JSON.stringify(data) });

try {
  const html = await fetch(u("/"));
  check("page served", html.status === 200 && (await html.text()).includes("KitchenDB"));

  let s = (await J("/api/state")).body;
  check("state ok", s.ok === true);
  check("recipe loaded with id from filename", s.recipes.soup && s.recipes.soup.id === "soup" && s.recipes.soup.name === "Test Soup");
  check("broken file reported, not fatal", s.bad.includes("broken.json") && !s.recipes.broken);
  check("settings delivered", s.settings.kid === "Kiddo");
  check("no week yet reads null, not empty", s.week === null);

  const rev0 = s.rev;
  let r = await send("PATCH", "/api/recipes/soup", { loved: true }, rev0);
  check("love saved", r.status === 200);
  check("love persisted to file, rest kept", (() => { const d = JSON.parse(fs.readFileSync(path.join(dir, "recipes/soup.json"))); return d.loved === true && d.name === "Test Soup"; })());
  check("revision moved", r.body.rev !== rev0);

  r = await send("PATCH", "/api/recipes/soup", { name: "Hacked" }, r.body.rev);
  check("page cannot rewrite recipe content", r.status === 400);
  r = await send("PATCH", "/api/recipes/..%2Fsettings", { loved: true });
  check("path traversal refused", r.status === 400);
  r = await send("PATCH", "/api/recipes/nope", { loved: true });
  check("unknown recipe 404", r.status === 404);

  // ---- week: a stale write is REFUSED, never silently overwrites ----
  s = (await J("/api/state")).body;
  const W1 = { label: "W", start: "2026-01-04", nights: [{ recipe: "soup", day: "Sun", date: "Jan 4", iso: "2026-01-04" }] };
  const putWeek = (doc, base) => J("/api/week", { method: "PUT", headers: { "content-type": "application/json", ...(base != null ? { "x-base-week": base } : {}) }, body: JSON.stringify(doc) });
  check("no week yet has a revision of its own", s.weekRev === "-");
  r = await putWeek(W1, s.weekRev);
  check("first week saved", r.status === 200 && typeof r.body.weekRev === "string" && r.body.weekRev !== "-");
  const wr1 = r.body.weekRev;
  r = await putWeek({ ...W1, label: "W2" }, wr1);
  check("a save built on the current week lands", r.status === 200);
  const wr2 = r.body.weekRev;
  // ...the other phone (or Claude) still holds wr1:
  r = await putWeek({ ...W1, label: "OTHER" }, wr1);
  check("a save built on an older week is refused 409", r.status === 409 && r.body.weekRev === wr2);
  check("the refused save did not touch the file", JSON.parse(fs.readFileSync(path.join(dir, "week.json"))).label === "W2");
  r = await putWeek(W1);
  check("a save with no base revision is refused", r.status === 409);
  await new Promise(ok => setTimeout(ok, 20));
  fs.writeFileSync(path.join(dir, "week.json"), JSON.stringify({ ...W1, label: "hand-edited" }));
  r = await putWeek(W1, wr2);
  check("a hand edit to week.json makes the page's base stale", r.status === 409);
  r = await putWeek({ nope: 1 }, "-");
  check("malformed week refused", r.status === 400);
  const recipeOnly = (await J("/api/state")).body;
  await new Promise(ok => setTimeout(ok, 20));
  fs.writeFileSync(path.join(dir, "recipes/soup.json"), JSON.stringify({ ...recipe, time: "12 min" }));
  r = await putWeek(W1, recipeOnly.weekRev);
  check("a recipe edit does NOT make a week save stale (only the week counts)", r.status === 200);

  // ---- lastCooked from the page, and undo ----
  r = await send("PATCH", "/api/recipes/soup", { lastCooked: "2026-01-05" });
  check("made-it date saved", r.status === 200 && JSON.parse(fs.readFileSync(path.join(dir, "recipes/soup.json"))).lastCooked === "2026-01-05");
  r = await send("PATCH", "/api/recipes/soup", { lastCooked: null });
  check("undo to never-cooked removes the field", r.status === 200 && !("lastCooked" in JSON.parse(fs.readFileSync(path.join(dir, "recipes/soup.json")))));
  r = await send("PATCH", "/api/recipes/soup", { lastCooked: "yesterday" });
  check("a non-date lastCooked is refused", r.status === 400);

  // ---- shopping list: shared, applied as operations so concurrent taps both land ----
  const op = o => J("/api/shop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) });
  // A tick only stands for something on the list, so the plan asks for these five (and one more).
  const keepWeek = fs.existsSync(path.join(dir, "week.json")) ? fs.readFileSync(path.join(dir, "week.json")) : null;
  fs.writeFileSync(path.join(dir, "recipes", "five.json"), JSON.stringify({ name: "Five things", short: "Five", serves: 2, ing: ["alder", "birch", "cedar", "dill", "elm", "zest"], steps: [{ t: "Mix." }] }));
  fs.writeFileSync(path.join(dir, "week.json"), JSON.stringify({ rolling: 1, label: "Next 7 days", nights: [{ recipe: "five", day: "Any", date: "Batch", iso: null }] }));
  await Promise.all(["alder", "birch", "cedar", "dill", "elm"].map(k => op({ week: "2026-01-04", op: "check", key: k, on: true })));
  let sh = JSON.parse(fs.readFileSync(path.join(dir, "shop.json")));
  check("five simultaneous ticks all land", sh.checks.length === 5 && sh.week === "2026-01-04");
  r = await op({ week: "2026-01-04", op: "check", key: "cedar", on: false });
  check("untick removes only that item", r.body.shop.checks.length === 4 && !r.body.shop.checks.includes("cedar"));
  // ---- Walmart item map ----
  const wmo = o => J("/api/walmart", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) });
  const wmRev0 = (await J("/api/rev")).body.rev;
  r = await wmo({ key: "creamy peanut butter", id: "https://www.walmart.com/ip/Great-Value-Creamy-Peanut-Butter-40-oz/10315479?classType=REGULAR", name: "GV PB" });
  check("a pasted product link is saved as its item number", r.status === 200 && r.body.walmart.items["creamy peanut butter"].id === "10315479");
  check("the map moves the revision (other phones pick it up)", (await J("/api/rev")).body.rev !== wmRev0);
  check("state carries the map", (await J("/api/state")).body.walmart.items["creamy peanut butter"].name === "GV PB");
  check("a non-Walmart link is refused", (await wmo({ key: "x", id: "https://example.com/ip/thing" })).status === 400);
  check("a missing key is refused", (await wmo({ id: "123456" })).status === 400);
  const hand = JSON.parse(fs.readFileSync(path.join(dir, "walmart.json"))); hand.items["egg"] = { id: "145051970", per: { each: 12 } };
  fs.writeFileSync(path.join(dir, "walmart.json"), JSON.stringify(hand));
  r = await wmo({ key: "egg", id: "145051970" });
  check("re-saving the same product keeps hand-set sizes", r.body.walmart.items.egg.per.each === 12);
  r = await wmo({ key: "oat milk", id: "911697164", name: "Oatly", img: "https://i5.walmartimages.com/seo/x.jpeg", price: 4.98 });
  r = await wmo({ key: "oat milk", id: "164081085", name: "Oatly Full Fat", img: "javascript:alert(1)" });
  let om = r.body.walmart.items["oat milk"];
  check("choosing another product keeps the first as an option", om.id === "164081085" && om.options.map(o => o.id).join() === "164081085,911697164" && om.options[1].img === "https://i5.walmartimages.com/seo/x.jpeg" && om.options[1].price === 4.98);
  check("an image that is not Walmart's is dropped", !("img" in om));
  r = await wmo({ key: "oat milk", id: "911697164" });
  om = r.body.walmart.items["oat milk"];
  check("going back to a saved option brings its name, photo and price", om.id === "911697164" && om.name === "Oatly" && om.img === "https://i5.walmartimages.com/seo/x.jpeg" && om.price === 4.98 && om.options.length === 2);
  r = await wmo({ key: "oat milk", skip: true });
  check("not-at-Walmart keeps the options to come back to", r.body.walmart.items["oat milk"].skip === true && r.body.walmart.items["oat milk"].options.length === 2);
  r = await wmo({ key: "salt", skip: true });
  check("not-at-Walmart is remembered", r.body.walmart.items.salt.skip === true);
  r = await wmo({ key: "salt", remove: true });
  check("and can be undone", !("salt" in r.body.walmart.items) && r.body.walmart.items.egg.id === "145051970");
  r = await op({ week: "2026-01-04", op: "pick", key: "any:soup", on: false });
  check("meal skip recorded", r.body.shop.pick["any:soup"] === false && r.body.shop.checks.length === 4);
  r = await op({ week: "2026-01-11", op: "check", key: "zest", on: true });
  check("a new week starts a fresh list", r.body.shop.checks.join() === "zest" && !("any:soup" in r.body.shop.pick));
  r = await op({ week: "2026-01-11", op: "clear" });
  fs.unlinkSync(path.join(dir, "recipes", "five.json"));
  keepWeek ? fs.writeFileSync(path.join(dir, "week.json"), keepWeek) : fs.unlinkSync(path.join(dir, "week.json"));
  check("uncheck all", r.body.shop.checks.length === 0);
  r = await op({ week: "2026-01-11", op: "explode" });
  check("unknown shop op refused", r.status === 400);
  check("state carries the shared list", (await J("/api/state")).body.shop.week === "2026-01-11");

  const srv2 = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: dir + "-missing", PORT: String(PORT + 1), INGRESS_ONLY: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise(ok => srv2.stdout.once("data", ok));
  const m = await (await fetch(`http://127.0.0.1:${PORT + 1}/api/state`)).json();
  check("missing data folder is an error, not an empty box", m.ok === false && m.error === "data_dir_missing");
  srv2.kill();

  // ---- timers: server-held, pushed through HA to whoever started them ----
  const calls = [];
  const fake = http.createServer((q, res) => { let b = ""; q.on("data", c => b += c); q.on("end", () => { calls.push({ path: q.url, auth: q.headers.authorization, body: JSON.parse(b || "{}") }); res.end(q.url === "/config" ? JSON.stringify({ time_zone: "Pacific/Kiritimati" }) : "[]"); }); });
  await new Promise(ok => fake.listen(0, ok));
  // The house's day comes from HA's time zone, never the container clock. Kiritimati is UTC+14,
  // so its date differs from UTC's for half of every day and from this machine's for most of it.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Kiritimati", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const tmrw = new Date(Date.parse(today + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
  const far = new Date(Date.parse(today + "T12:00:00Z") + 9 * 864e5).toISOString().slice(0, 10);
  fs.writeFileSync(path.join(dir, "recipes/stew.json"), JSON.stringify({ name: "Test Stew", short: "Stew", time: "45 min", art: { vessel: "pot", fill: "#A55" }, lastCooked: today }));
  fs.writeFileSync(path.join(dir, "week.json"), JSON.stringify({ label: "T", start: today, nights: [{ recipe: "soup", day: "X", date: "X", iso: today },
    { recipe: "stew", day: "Y", date: "Y", iso: tmrw }, { recipe: "soup", day: "Z", date: "Z", iso: far }, { recipe: "soup", day: "Any", date: "Batch", iso: null }] }));
  const P4 = PORT + 3, u4 = p => `http://127.0.0.1:${P4}${p}`;
  const boot4 = () => { const p = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: dir, PORT: String(P4), INGRESS_ONLY: "0",
      HA_API: `http://127.0.0.1:${fake.address().port}`, HA_TOKEN: "tok", PANEL_HOST: "abc123-week-kitchen", TIMER_NOTIFY: "alice=notify.mobile_app_a,mobile_app_all,bob=mobile_app_b,bad service,tablet=mobile_app_t" }, stdio: ["ignore", "pipe", "inherit"] });
    return new Promise(ok => p.stdout.once("data", () => ok(p))); };
  let srv4 = await boot4();
  const T = async (method, p, data, hdr) => { const r = await fetch(u4(p), { method, headers: { "content-type": "application/json", ...(hdr || {}) }, body: data ? JSON.stringify(data) : undefined }); return { status: r.status, body: await r.json() }; };
  r = await T("POST", "/api/timers", { label: "Soup: Simmer", step: "Simmer", sec: 1, key: "soup:3" }, { "x-remote-user-name": "Alice" });
  check("timer created with an end on the server clock", r.status === 200 && r.body.timer.end > Date.now() && r.body.timer.key === "soup:3");
  const tid = r.body.timer.id, tEnd = r.body.timer.end;
  check("bad timer refused", (await T("POST", "/api/timers", { label: "x", sec: -5 })).status === 400);
  check("state says push is configured", (await T("GET", "/api/state")).body.push === true);
  await new Promise(ok => setTimeout(ok, 3600));
  const isLive = c => c.path.startsWith("/services/notify/") && String(c.body.data && c.body.data.tag).startsWith("wk-live-");
  const pushes = calls.filter(c => c.path.startsWith("/services/notify/") && c.body.message !== "clear_notification" && !isLive(c));
  const lives = calls.filter(isLive), started = lives.filter(c => c.body.data.live_update === true);
  check("a running timer is a live activity on the same phones", started.map(c => c.path.split("/").pop()).sort().join() === "mobile_app_a,mobile_app_all"
    && started.every(c => c.body.title === "Simmer" && c.body.data.chronometer === true && c.body.data.when === Math.round(tEnd / 1000)
      && c.body.data.url === "/abc123_week_kitchen" && c.body.data.tag === "wk-live-" + tid));
  check("the live activity ends when the timer rings, once per phone", lives.length === 4 && lives.slice(2).every(c => c.body.message === "clear_notification"));
  const to = pushes.map(c => c.path.split("/").pop()).sort().join();
  check("timer pushed to its starter and to the everyone-target, not to bob", to === "mobile_app_a,mobile_app_all");
  check("push is time-sensitive and tagged", pushes.every(c => c.auth === "Bearer tok" && c.body.data.push["interruption-level"] === "time-sensitive" && c.body.data.tag === "wk-" + tid));
  check("push fires once, not every tick", pushes.length === 2);
  const sensor = calls.find(c => c.path === "/states/sensor.week_kitchen_tonight");
  check("tonight sensor posted with tonight's recipe", !!sensor && sensor.body.state === "Test Soup" && sensor.body.attributes.recipe === "soup");
  const A = sensor ? sensor.body.attributes : {};
  check("tonight is the house's date (HA time zone), not the container's", A.date === today && A.time_zone === "Pacific/Kiritimati");
  check("tonight names tomorrow's dish", A.tomorrow && A.tomorrow.recipe === "stew" && A.tomorrow.time === "45 min" && !("svg" in A.tomorrow));
  check("a recipe with no art sends no picture, not an empty one", A.svg === null);
  const tm = calls.find(c => c.path === "/states/sensor.week_kitchen_tomorrow"), TA = tm ? tm.body.attributes : {};
  check("tomorrow's sensor carries the dish drawn by dish.js", tm && tm.body.state === "Test Stew" && /^<svg class="dish-svg"/.test(TA.svg || "")
    && /clipPath id="wkd-tomorrow"/.test(TA.svg) && TA.svg.length < 14000 && !/\n/.test(TA.svg));
  check("cooked is today's lastCooked only", A.cooked === false);
  check("planned counts dated nights in the next 7 days, not batch or far ones", A.planned === 2);
  let st4 = (await T("GET", "/api/state")).body;
  check("rung timer reported as rung", st4.timers.length === 1 && st4.timers[0].rung > 0);
  srv4.kill(); srv4 = await boot4();
  st4 = (await T("GET", "/api/state")).body;
  check("timers survive a restart", st4.timers.length === 1 && st4.timers[0].id === tid);
  r = await T("POST", "/api/timers/" + tid, { add: 60 });
  check("+1 min re-arms a rung timer", r.status === 200 && r.body.timers[0].rung === 0 && r.body.timers[0].end > Date.now() + 50e3);
  r = await T("DELETE", "/api/timers/" + tid);
  check("timer dismissed", r.status === 200 && r.body.timers.length === 0);
  check("dismissing unknown timer is 404", (await T("DELETE", "/api/timers/0123456789")).status === 404);
  check("rung push cleared from the lock screen", calls.some(c => c.body.message === "clear_notification" && c.body.data.tag === "wk-" + tid));
  await new Promise(ok => setTimeout(ok, 200));
  const re = calls.filter(isLive).slice(4);
  check("+1 min on a rung timer starts the live activity again, and dismissing ends it", re.length === 4
    && re.slice(0, 2).every(c => c.body.data.live_update && c.body.data.when > tEnd / 1000 + 50) && re.slice(2).every(c => c.body.message === "clear_notification"));
  check("the finish alert still names the recipe", pushes.every(c => c.body.message === "Soup: Simmer"));
  check("the page sends the step on its own", /addTimer\(r\.short\+": "\+s\.h,s\.t,b\.dataset\.tkey,s\.h\)/.test(fs.readFileSync(path.join(APP, "www/index.html"), "utf8")));
  calls.length = 0;
  await T("POST", "/api/timers", { label: "Shared", sec: 1, tablet: true }, { "x-remote-user-name": "Alice" });
  await new Promise(ok => setTimeout(ok, 3600));
  check("a timer without a step shows its label", calls.filter(isLive).some(c => c.body.title === "Shared"));
  check("a timer started on a tablet also reaches the tablet target", calls.filter(c => c.path.startsWith("/services/notify/") && !isLive(c)).map(c => c.path.split("/").pop()).sort().join() === "mobile_app_a,mobile_app_all,mobile_app_t");
  for (const x of (await T("GET", "/api/state")).body.timers) await T("DELETE", "/api/timers/" + x.id);
  // ---- the plan is a rolling seven days: past nights leave, unmade ones wait in notmade ----
  const ago = n => new Date(Date.parse(today + "T12:00:00Z") - n * 864e5).toISOString().slice(0, 10);
  const plus = n => new Date(Date.parse(today + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  fs.writeFileSync(path.join(dir, "recipes", "stew.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, "recipes", "stew.json"))), lastCooked: ago(2) }));
  fs.writeFileSync(path.join(dir, "week.json"), JSON.stringify({ label: "Old", start: ago(3), nights: [
    { recipe: "soup", day: "X", date: "X", iso: ago(3) },                    // never opened, never made -> not made
    { recipe: "stew", day: "X", date: "X", iso: ago(2) },                    // "We made this" that day -> made
    { recipe: "soup", day: "X", date: "X", iso: ago(1), opened: ago(1) },    // opened in cook mode -> made
    { recipe: "stew", day: "X", date: "X", iso: ago(20) },                   // too old to remember at all
    { recipe: "soup", day: "X", date: "X", iso: plus(2) },
    { recipe: "stew", day: "Any", date: "Batch", iso: null }],
    notmade: [{ recipe: "stew", iso: ago(9) }], past: [{ recipe: "stew", iso: ago(12), made: true }] }));
  const wk = (await T("GET", "/api/state")).body.week;
  check("past nights leave the calendar; today onward and batch stay", wk.nights.length === 2 && wk.nights[0].iso === plus(2) && wk.nights[1].iso === null);
  check("an unopened, unmade night goes to notmade, once", wk.notmade.length === 1 && wk.notmade[0].recipe === "soup" && wk.notmade[0].iso === ago(3));
  check("notmade clears itself after seven days", !wk.notmade.some(x => x.iso === ago(9)));
  check("past remembers the last seven days, made or not", wk.past.map(x => x.iso + (x.made ? "+" : "-")).join() === [ago(3) + "-", ago(2) + "+", ago(1) + "+"].join());
  check("the swept file is a rolling plan, no week start", wk.rolling === 1 && !("start" in wk) && wk.label === "Next 7 days");
  check("a swept plan is left alone the second time", (await T("GET", "/api/state")).body.weekRev === (await T("GET", "/api/state")).body.weekRev);
  let opn = await T("POST", "/api/week/opened", { recipe: "soup" });
  check("opening a meal planned for a later night does not mark it", opn.status === 200 && opn.body.marked === false
    && !JSON.parse(fs.readFileSync(path.join(dir, "week.json"))).nights[0].opened);
  { const f = path.join(dir, "week.json"), w = JSON.parse(fs.readFileSync(f)); w.nights[0].iso = today; fs.writeFileSync(f, JSON.stringify(w)); }
  opn = await T("POST", "/api/week/opened", { recipe: "soup" });
  { const f = path.join(dir, "week.json"), w = JSON.parse(fs.readFileSync(f)); w.nights[0].iso = plus(2); fs.writeFileSync(f, JSON.stringify(w)); }
  check("opening a planned meal in cook mode marks its night", opn.status === 200 && opn.body.marked === true
    && JSON.parse(fs.readFileSync(path.join(dir, "week.json"))).nights[0].opened === today);
  opn = await T("POST", "/api/week/opened", { recipe: "stew" });
  check("a meal with no dated night is a no-op", opn.status === 200 && opn.body.marked === false);
  check("opened refuses a bad recipe id", (await T("POST", "/api/week/opened", { recipe: "../x" })).status === 400);
  let shr = await T("POST", "/api/shop", { week: "rolling", op: "pick", key: plus(2) + ":soup", on: false });
  shr = await T("POST", "/api/shop", { week: "rolling", op: "pick", key: "any:stew", on: false });
  shr = await T("POST", "/api/shop", { week: "rolling", op: "through", iso: plus(3) });
  check("shop through sets the last day and drops dated picks only", shr.body.shop.through === plus(3) && !(plus(2) + ":soup" in shr.body.shop.pick) && shr.body.shop.pick["any:stew"] === false);
  shr = await T("POST", "/api/shop", { week: "rolling", op: "pick", keys: [plus(1) + ":soup", plus(1) + ":stew"], on: false });
  check("a whole day's meals go off in one operation", shr.status === 200 && shr.body.shop.pick[plus(1) + ":soup"] === false && shr.body.shop.pick[plus(1) + ":stew"] === false && shr.body.shop.pick["any:stew"] === false);
  shr = await T("POST", "/api/shop", { week: "rolling", op: "pick", keys: [plus(1) + ":soup"], on: true });
  check("...and back on, leaving the others", shr.body.shop.pick[plus(1) + ":soup"] === true && shr.body.shop.pick[plus(1) + ":stew"] === false);
  check("a malformed day op is refused", (await T("POST", "/api/shop", { week: "rolling", op: "pick", keys: [1, 2], on: true })).status === 400);
  const pg = await fetch(u4("/")).then(r => r.text()), dj = await fetch(u4("/dish.js"));
  check("the page loads the shared dish renderer", /<script src="dish.js"><\/script>/.test(pg) && dj.status === 200 && /function dish\(/.test(await dj.text()));
  srv4.kill(); fake.close();

  // ---- the house grocery list: a pretend Home Assistant to-do list that drops nothing by itself ----
  { const G = "todo.test_list", gdir = fs.mkdtempSync(path.join(os.tmpdir(), "wkg-")); let todo = [{ uid: "u1", summary: "Paper towels", status: "needs_action" }], n = 1, down = false;
    fs.mkdirSync(path.join(gdir, "recipes"));
    fs.writeFileSync(path.join(gdir, "recipes/soup.json"), JSON.stringify({ name: "Soup", short: "Soup", ing: ["2 cups oat milk", "3 carrots", "Salt"] }));
    fs.writeFileSync(path.join(gdir, "week.json"), JSON.stringify({ label: "T", nights: [{ recipe: "soup", iso: null }] }));
    const sent = [];
    const hass = http.createServer((q, res) => { let b = ""; q.on("data", c => b += c); q.on("end", () => {
      const d = JSON.parse(b || "{}"), out = o => res.end(JSON.stringify(o));
      if (q.url === "/config") return out({ time_zone: "UTC" });
      if (q.url === "/states/" + G) return out({ state: down ? "unavailable" : String(todo.filter(t => t.status === "needs_action").length) });
      if (q.url.startsWith("/services/todo/get_items")) return out({ service_response: { [G]: { items: todo } } });
      const svc = (q.url.match(/^\/services\/todo\/(\w+)$/) || [])[1];
      if (svc) { sent.push(svc + ":" + d.item); const it = todo.find(t => t.uid === d.item);
        if (svc === "add_item") todo.push({ uid: "u" + (++n), summary: d.item, status: "needs_action" });
        else if (svc === "remove_item") todo = todo.filter(t => t !== it); else if (it) it.status = d.status; }
      out([]); }); });
    await new Promise(ok => hass.listen(0, ok));
    const P5 = PORT + 4, srv5 = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: gdir, PORT: String(P5), INGRESS_ONLY: "0", HA_API: `http://127.0.0.1:${hass.address().port}`, HA_TOKEN: "tok", GROCERY_LIST: G, GROCERY_MS: "80", GROCERY_SETTLE: "200" }, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise(ok => srv5.stdout.once("data", ok));
    const K = async (p, d) => { const r = await fetch(`http://127.0.0.1:${P5}${p}`, d ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) } : {}); return r.json(); };
    const until = async f => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise(ok => setTimeout(ok, 50)); } return false; };
    const has = (re, st) => todo.some(t => re.test(t.summary) && t.status === (st || "needs_action")), checks = async () => (await K("/api/state")).shop.checks;
    check("grocery: the plan's items go on the to-do list", await until(() => has(/oat milk/i) && has(/carrot/i)));
    check("grocery: pantry basics do not", !has(/salt/i));
    check("grocery: a hand item reaches the shopping list", (await K("/api/state")).grocery.items.join() === "Paper towels");
    await new Promise(ok => setTimeout(ok, 500));
    check("grocery: a settled list is left alone", sent.length === 2);
    todo.find(t => /oat/i.test(t.summary)).status = "completed";
    check("grocery: a tick there is a tick here", await until(async () => (await checks()).includes("oat milk")));
    await K("/api/shop", { week: "rolling", op: "check", key: "carrot", on: true });
    check("grocery: a tick here is a tick there", await until(() => has(/carrot/i, "completed")));
    await K("/api/shop", { week: "rolling", op: "check", key: "carrot", on: false });
    check("grocery: unticking puts it back", await until(() => has(/carrot/i)));
    await K("/api/grocery", { name: "  Dish   soap " });
    check("grocery: an item typed here goes there", await until(() => has(/^Dish soap$/)));
    await new Promise(ok => setTimeout(ok, 500));   // a sync has to see it on the list before dropping it means anything
    todo = todo.filter(t => t.summary !== "Dish soap");
    check("grocery: an item dropped there counts as bought", await until(async () => (await checks()).includes("dish soap")));
    await K("/api/grocery", { name: "Dish soap" });
    check("grocery: asking again asks again", await until(() => has(/^Dish soap$/)) && !(await checks()).includes("dish soap"));
    down = true; const before = sent.length;
    check("grocery: an unreachable list says so", await until(async () => (await K("/api/state")).grocery.ok === false));
    check("grocery: and nothing is ticked or sent meanwhile", sent.length === before && !(await checks()).includes("carrot"));
    down = false; await until(async () => (await K("/api/state")).grocery.ok);
    const keep = todo; todo = []; await new Promise(ok => setTimeout(ok, 330)); todo = keep;
    await new Promise(ok => setTimeout(ok, 300));
    check("grocery: one empty answer does not tick everything", !(await checks()).includes("carrot"));
    await K("/api/shop", { week: "rolling", op: "pick", key: "any:soup", on: false });
    check("grocery: taking the meal off takes its items back, not yours", await until(() => !has(/carrot/i)) && has(/Paper towels/) && has(/Dish soap/));
    check("grocery: never deletes what a person added", !sent.some(x => x === "remove_item:u1"));
    srv5.kill(); hass.close(); fs.rmSync(gdir, { recursive: true, force: true }); }

  // ---- HA forgets an API-set state on restart: a lost sensor is sent again, a kept one is not ----
  {
    const NAMES = ["sensor.week_kitchen_tonight", "sensor.week_kitchen_tomorrow"];
    let mode = "up"; const held = new Set(), posts = [], looks = [];
    const hass = http.createServer((q, res) => { q.resume(); q.on("end", () => {
      const e = q.url.startsWith("/states/") ? q.url.slice(8) : null;
      if (e && q.method === "POST") { posts.push(e); held.add(e); return res.end("{}"); }
      if (e) { looks.push(e); res.statusCode = mode === "starting" ? 503 : held.has(e) ? 200 : 404; return res.end("{}"); }
      res.end(q.url === "/config" ? JSON.stringify({ time_zone: "UTC" }) : "[]"); }); });
    await new Promise(ok => hass.listen(0, ok));
    const until = async f => { for (let i = 0; i < 80 && !f(); i++) await new Promise(ok => setTimeout(ok, 100)); return f(); };
    const count = (a, e) => a.filter(x => x === e).length;
    const rounds = n => { const from = NAMES.map(e => count(looks, e)); return until(() => NAMES.every((e, i) => count(looks, e) >= from[i] + n)); };
    const srv6 = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT + 5), INGRESS_ONLY: "0",
      HA_API: `http://127.0.0.1:${hass.address().port}`, HA_TOKEN: "tok", SENSOR_MS: "150" }, stdio: ["ignore", "pipe", "inherit"] });
    check("both dinner sensors are looked for between posts", await until(() => posts.length >= 2) && await rounds(3));
    check("a sensor HA still has is not sent again", posts.length === 2);
    mode = "starting"; held.clear();
    check("an error while HA starts is not taken for a lost sensor", await rounds(3) && posts.length === 2);
    mode = "up";
    check("a lost sensor is sent again, once each", await until(() => posts.length >= 4) && await rounds(3) && NAMES.every(e => count(posts, e) === 2));
    srv6.kill(); hass.close();
  }


  // ---- what the app writes survives damage, repeats and restarts ----
  {
    const ddir = fs.mkdtempSync(path.join(os.tmpdir(), "wk-safe-")), at = (...p) => path.join(ddir, ...p);
    fs.mkdirSync(at("recipes"));
    const put = (f, v) => fs.writeFileSync(at(f), typeof v === "string" ? v : JSON.stringify(v));
    const get = f => JSON.parse(fs.readFileSync(at(f), "utf8"));
    put("recipes/stew.json", { name: "Test Stew", short: "Stew", time: "45 min", ing: ["2 carrots", "1 cup oat milk"] });
    put("recipes/hash.json", { name: "Test Hash", short: "Hash", time: "20 min", ing: ["3 carrots"] });
    const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    const night = (id, n) => ({ recipe: id, day: "D", date: "D", iso: day(n) });
    put("week.json", { label: "T", start: day(0), nights: [night("stew", 0), night("hash", 2)] });
    const sent = [];
    let slowAlert = 0, ringing = false;
    const hass = http.createServer((q, res) => { let b = ""; q.on("data", c => b += c); q.on("end", async () => {
      const d = JSON.parse(b || "{}"), tag = String((d.data || {}).tag || "");
      if (/^wk-(?!live)/.test(tag)) { if (d.message !== "clear_notification") ringing = true, await new Promise(ok => setTimeout(ok, slowAlert)); sent.push(d.message === "clear_notification" ? "clear" : "alert"); }
      res.end(q.url === "/config" ? JSON.stringify({ time_zone: "UTC" }) : "[]"); }); });
    await new Promise(ok => hass.listen(0, ok));
    const P7 = PORT + 6;
    const boot = async () => { const c = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: ddir, PORT: String(P7), INGRESS_ONLY: "0", HEAL_MS: "400",
        HA_API: `http://127.0.0.1:${hass.address().port}`, HA_TOKEN: "tok", TIMER_NOTIFY: "mobile_app_a" }, stdio: ["ignore", "pipe", "ignore"] });
      await new Promise(ok => c.stdout.once("data", ok)); return c; };
    const A = async (method, p, d, h) => { const r = await fetch(`http://127.0.0.1:${P7}${p}`, { method, headers: { "content-type": "application/json", ...(h || {}) }, body: d ? JSON.stringify(d) : undefined });
      return { status: r.status, body: await r.json().catch(() => ({})) }; };
    const until = async f => { for (let i = 0; i < 80; i++) { if (await f()) return true; await new Promise(ok => setTimeout(ok, 50)); } return false; };
    const nap = ms => new Promise(ok => setTimeout(ok, ms));
    const state = async () => (await A("GET", "/api/state")).body;
    const save = async nights => { const st = await state(); return A("PUT", "/api/week", { label: "T", start: day(0), nights }, { "x-base-week": st.weekRev }); };
    let c = await boot();
    try {
      // ticks belong to the meals they were bought for
      await A("POST", "/api/shop", { week: "rolling", op: "check", key: "carrot", on: true });
      await A("POST", "/api/shop", { week: "rolling", op: "check", key: "oat milk", on: true });
      check("shop: a tick holds while its meals do", (await state()).shop.checks.sort().join() === "carrot,oat milk");
      await save([night("stew", 0), night("hash", 2), night("stew", 4)]);
      check("shop: a later meal needing it again brings the item back", (await state()).shop.checks.length === 0);
      await save([night("stew", 0), night("hash", 2)]);
      check("shop: taking that meal off again leaves it bought", (await state()).shop.checks.sort().join() === "carrot,oat milk");

      // opening a recipe ahead of its night is not making it
      await A("POST", "/api/week/opened", { recipe: "hash", iso: day(2) });
      check("opened: looking at a later night's recipe does not count", !get("week.json").nights.some(n => n.opened));

      // damaged files: never written over, put back from the last good copy
      await A("POST", "/api/walmart", { key: "carrot", id: "123456", name: "Carrots" });
      const good = {}; for (const f of ["week.json", "shop.json"]) good[f] = fs.readFileSync(at(f), "utf8");
      await state(); await until(() => fs.existsSync(at("backup", "week.json")) && fs.existsSync(at("backup", "shop.json")));
      const bad = '{"label":"T","nights":[{"recipe":"stew",';
      put("week.json", bad); put("shop.json", '{"checks":["carrot"');
      const st = await A("GET", "/api/state");
      check("damaged: the app still opens, on the last good plan", st.status === 200 && st.body.ok === true && st.body.week.nights.length === 2);
      check("damaged: a save is refused, not written over it", (await A("POST", "/api/shop", { week: "rolling", op: "check", key: "oat milk", on: false })).status === 503 && fs.readFileSync(at("shop.json"), "utf8") === '{"checks":["carrot"');
      put("walmart.json", '{"items":{"carrot"');
      check("damaged: one more product does not replace the whole map", (await A("POST", "/api/walmart", { key: "egg", id: "654321" })).status === 503);
      check("damaged: and the map comes back whole", await until(async () => { await state(); try { return get("walmart.json").items.carrot.id === "123456"; } catch { return false; } }));
      check("damaged: the good copies go back by themselves", await until(async () => { await state(); return fs.readFileSync(at("week.json"), "utf8") === good["week.json"] && fs.readFileSync(at("shop.json"), "utf8") === good["shop.json"]; }));
      check("damaged: the broken file is kept beside them", fs.existsSync(at("backup")) && fs.readdirSync(at("backup")).some(f => /^week\.damaged-/.test(f) && fs.readFileSync(at("backup", f), "utf8") === bad));
      check("damaged: and the page is told", ((await state()).restored || []).map(r => r.name).sort().join() === "shop,walmart,week");
      check("damaged: saving works again after", (await save([night("stew", 0)])).status === 200);

      // the alert and the clear that follows it keep their order, however slow the first is
      slowAlert = 2500;
      const t = (await A("POST", "/api/timers", { label: "S", step: "S", sec: 1, key: "stew:1" })).body.timer;
      await until(() => ringing); await A("DELETE", "/api/timers/" + t.id);
      check("timer: its alert never lands after its own clear", await until(() => sent.length >= 2) && sent.join() === "alert,clear");

      // a timer file the share cannot give yet is waited for, not replaced
      c.kill(); await nap(200);
      const held = JSON.stringify({ list: [{ id: "0123456789", label: "K", step: "K", key: "stew:2", sec: 900, end: Date.now() + 9e5 }] });
      fs.rmSync(at("timers.json"), { force: true }); fs.mkdirSync(at("timers.json"));       // there, and unreadable
      c = await boot();
      await A("POST", "/api/timers", { label: "N", step: "N", sec: 600, key: "stew:3" });
      fs.rmSync(at("timers.json"), { recursive: true, force: true }); put("timers.json", held);
      check("timer: one running before a bad start is still running after it", await until(async () => { const k = ((await state()).timers || []).map(x => x.key).sort().join(); return k === "stew:2,stew:3"; }));
    } finally { c.kill(); hass.close(); fs.rmSync(ddir, { recursive: true, force: true }); }
  }

  const srv3 = spawn(process.execPath, [path.join(APP, "server.mjs")], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT + 2) }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise(ok => srv3.stdout.once("data", ok));
  check("non-ingress caller refused by default", (await fetch(`http://127.0.0.1:${PORT + 2}/api/state`)).status === 403);
  srv3.kill();
} finally {
  srv.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
