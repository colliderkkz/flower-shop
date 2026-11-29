// Local preview of the real front end on mock data; nothing touches a real shop.
//   node design/prototype/serve.mjs     (Node 22.18+ / 24, which can import the .ts sources)
//   then open http://localhost:8790/prototype/   (?owner=1 to be the shop owner, ?hour=11 to see the shop at 11:00 today)
//   and /prototype/kit.html
// /prototype/ is public/index.html with mock-server.js in front of app.js: the page, app.js and feed.js are the
// production files, so a change made there shows up here too. See docs/architecture.md.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TEMPLATES, templateArt } from "../../src/templates.ts";
import { CHARM_PAL, CHARM_RING, DRINKS, DRINK_CATS, SEED_PRICE, SHOW_MAX } from "../../src/perks.ts";
import { ITEMS } from "../../src/items.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(here, "../../public");
const DESIGN = path.resolve(here, "..");
const PORT = Number(process.env.PORT || 8790);

// the counter menu, as /api/drinks serves it (src/index.ts)
const DRINKS_MENU = { cats: DRINK_CATS, pal: CHARM_PAL, ring: CHARM_RING, drinks: DRINKS, seedPrice: SEED_PRICE, showMax: SHOW_MAX, items: ITEMS };

function mockState() {
  const FLOOR_Y = 172, STORY_H = 70, now = Date.now();
  let id = 1;
  const plants = [];
  const P = (o) => plants.push({ id: id++, kind: "flower", deco: "", season: "", art: "", pot: 0, status: "bloom", plantedBy: "", note: "", owner: "", handle: "", avatar: "", claimedBy: "", plantedAt: now, stageAt: now, water: 0, ...o });
  const F = (deco, x, y) => P({ kind: "furniture", deco, x, y });
  F("counter", 76, FLOOR_Y); F("poster", 70, 122); F("window", 74, 66); F("tank", 96, 66); F("board", 53, 94);
  F("clock", 97, 87); F("pendant", 114, 57); F("vine", 156, 55); F("vine", 242, 55);
  for (let k = 2; k < 8; k++) F("window", 74, FLOOR_Y - k * STORY_H - 36);
  const t = (k) => TEMPLATES.find((x) => x.key === k) || TEMPLATES[0];
  // templateKey only helps the mock feed pick a flower to share; the real state has no such field
  const fl = (key, x, y, o = {}) => P({ art: templateArt(key), season: t(key).season || "", templateKey: key, x, y, ...o });
  fl("lily", 146, 138, { plantedBy: "店主", note: "像水母一样漂呀漂", pot: 1, water: 2 });
  fl("sunflower", 246, 172, { plantedBy: "店主", note: "热乎乎的", pot: 2 });
  fl("dandelion", 74, 66, { plantedBy: "店主", note: "吹一口气就飞走啦" });
  const keys = TEMPLATES.filter((x) => (x.kind || "flower") === "flower").map((x) => x.key);
  const spots = [[160,172],[180,172],[200,172],[220,172],[270,172],[150,102],[175,102],[200,102],[230,102],[260,102],[60,102],[40,172],[160,32],[190,32],[215,32],[250,32],[60,32],[170,-38],[210,-38]];
  const names = ["小葵", "momo", "夜猫子", "阿蓝", "Rin", "豆豆", "路人", "茉莉", "Kai"];
  spots.forEach(([x, y], i) => fl(keys[i % keys.length], x, y, { plantedBy: names[i % names.length], status: i % 5 === 3 ? "sprout" : i % 7 === 4 ? "seed" : "bloom", pot: i % 4, water: i % 3, note: i % 3 === 0 ? "今天也要好好长大" : "" }));
  // jellyfish live in tanks (src/jellies.ts): the built-in tank has the shop's own and two adopted ones
  const tank = plants.find((p) => p.deco === "tank");
  const J = (id, name, key, adopter, keeper, daysAgo, mood, fullness) => ({ id, tank: tank.id, name, species: key, art: templateArt(key),
    adopter, handle: "", keeper, adoptedAt: now - daysAgo * 86_400_000, status: "calm", mood, fullness });
  const jellies = [J(1, "小粉", "jelly-pink", "花铺", "", 30, 80, 80), J(2, "月月", "jelly-moon", "小葵", "a0001", 6, 90, 70), J(3, "灯灯", "jelly-lantern", "阿蓝", "d0004", 2, 60, 85)];
  return { plants, jellies, tanks: { [tank.id]: 4 }, ledger: [], stats: { seeds: 128, claimed: 31, online: 4 },
    config: { flower: { on: true, draw: true, only: null }, jelly: { on: true, draw: true, only: null }, furniture: { on: true, draw: true, only: null }, house: { floors: 7, stories: 8, width: 320, greenhouse: 8, windows: { 1: "full", 2: "full", 5: "full" } } },
    serverTime: now };
}

const MOCK_JS = () => `window.__MOCK_STATE__ = ${JSON.stringify(mockState())};
window.__MOCK_DRINKS__ = ${JSON.stringify(DRINKS_MENU)};
window.__MOCK_JELLY_PRESETS__ = ${JSON.stringify(TEMPLATES.filter((t) => t.kind === "jelly").map((t) => ({ key: t.key, name: t.name, art: t.art })))};
` + fs.readFileSync(path.join(here, "mock-server.js"), "utf8");

// ?hour=11 (0-23, or 16.75 for a quarter to five): the page's clock reads that hour of today, to look at the windows by day, at dusk or at night
const HOUR_JS = `(() => {
  const h = new URLSearchParams(location.search).get("hour");
  if (h === null || !/^\\d{1,2}(\\.\\d+)?$/.test(h)) return;
  const Real = Date, t = new Real();
  t.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
  const off = t - Real.now();
  class D extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } }
  window.Date = D;
})();`;

// the production page, with the mock data layer loaded before app.js
const PAGE = () => fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8")
  .replace("<title>花铺</title>", "<title>花铺 · 原型（模拟数据）</title>")
  .replace('<script src="/app.js"></script>', `<script>${HOUR_JS}</script>\n  <script src="/prototype/mock.js"></script>\n  <script src="/app.js"></script>`);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const json = (v) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
  if (u.pathname === "/api/templates") return json(TEMPLATES);
  if (u.pathname === "/api/state") return json(mockState());
  if (u.pathname === "/api/drinks") return json(DRINKS_MENU);
  if (u.pathname === "/api/me") return json({ login: false, user: null });
  if (u.pathname === "/favicon.ico") { res.statusCode = 204; return res.end(); }
  if (u.pathname === "/prototype/mock.js") { res.setHeader("content-type", TYPES[".js"]); return res.end(MOCK_JS()); }
  if (u.pathname === "/" || u.pathname === "/prototype" || u.pathname === "/prototype/" || u.pathname === "/prototype/index.html") {
    res.setHeader("content-type", TYPES[".html"]);
    return res.end(PAGE());
  }
  // design tools (kit.html, sky and scene sketches) from design/, everything else from public/
  for (const root of [DESIGN, PUBLIC]) {
    const p = path.join(root, decodeURIComponent(u.pathname));
    if (p.startsWith(root) && fs.existsSync(p) && fs.statSync(p).isFile()) {
      res.setHeader("content-type", TYPES[path.extname(p)] || "application/octet-stream");
      return res.end(fs.readFileSync(p));
    }
  }
  res.statusCode = 404;
  res.end("not found");
}).listen(PORT, () => console.log(`prototype: http://localhost:${PORT}/prototype/   kit: http://localhost:${PORT}/prototype/kit.html`));
