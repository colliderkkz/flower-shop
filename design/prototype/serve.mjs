// Local preview for the visual prototype. Mock data only; nothing touches a real shop.
//   node design/prototype/serve.mjs     (Node 22.18+ / 24, which can import the .ts templates)
//   then open http://localhost:8790/prototype/          and  /prototype/kit.html
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TEMPLATES, templateArt } from "../../src/templates.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(here, "../../public");
const DESIGN = path.resolve(here, "..");
const PORT = Number(process.env.PORT || 8790);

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
  const fl = (key, x, y, o = {}) => P({ art: templateArt(key), season: t(key).season || "", x, y, ...o });
  fl("lily", 146, 138, { plantedBy: "店主", note: "像水母一样漂呀漂", pot: 1, water: 2 });
  fl("sunflower", 246, 172, { plantedBy: "店主", note: "热乎乎的", pot: 2 });
  fl("dandelion", 74, 66, { plantedBy: "店主", note: "吹一口气就飞走啦" });
  const keys = TEMPLATES.filter((x) => (x.kind || "flower") === "flower").map((x) => x.key);
  const spots = [[160,172],[180,172],[200,172],[220,172],[270,172],[150,102],[175,102],[200,102],[230,102],[260,102],[60,102],[40,172],[160,32],[190,32],[215,32],[250,32],[60,32],[170,-38],[210,-38]];
  const names = ["小葵", "momo", "夜猫子", "阿蓝", "Rin", "豆豆", "路人", "茉莉", "Kai"];
  spots.forEach(([x, y], i) => fl(keys[i % keys.length], x, y, { plantedBy: names[i % names.length], status: i % 5 === 3 ? "sprout" : i % 7 === 4 ? "seed" : "bloom", pot: i % 4, water: i % 3, note: i % 3 === 0 ? "今天也要好好长大" : "" }));
  P({ kind: "jelly", art: templateArt(TEMPLATES.find((x) => x.kind === "jelly").key), x: 200, y: 140 });
  return { plants, ledger: [], stats: { seeds: 128, claimed: 31, online: 4 },
    config: { flower: { on: true, draw: true, only: null }, jelly: { on: true, draw: true, only: null }, furniture: { on: true, draw: true, only: null }, house: { stories: 8, width: 320, greenhouse: 8 } },
    serverTime: now };
}

// a pretend shop socket: says hello with the mock state and three other visitors
const MOCK_JS = () => `window.__MOCK_STATE__ = ${JSON.stringify(mockState())};
(() => {
  class FakeWS {
    constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 10); }
    send(raw) {
      const m = JSON.parse(raw);
      if (m.type !== "hello") return;
      const msg = { type: "welcome", you: { sid: "me000001", name: m.name, look: m.look, x: 60, y: 172, owner: "abc", synced: false, isOwner: /[?&]owner=1/.test(location.search) },
        peers: [{ sid: "p1", name: "小葵", look: [1, 3, 1], x: 180, y: 172 }, { sid: "p2", name: "momo", look: [4, 5, 2], x: 210, y: 102 }, { sid: "p3", name: "夜猫子", look: [7, 6, 0], x: 240, y: 32 }],
        state: window.__MOCK_STATE__ };
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(msg) }), 5);
    }
    close() {}
  }
  window.WebSocket = FakeWS;
})();`;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/api/templates") return res.end(JSON.stringify(TEMPLATES));
  if (u.pathname === "/api/state") return res.end(JSON.stringify(mockState()));
  if (u.pathname === "/favicon.ico") { res.statusCode = 204; return res.end(); }
  if (u.pathname === "/api/me") return res.end('{"login":false,"user":null}');
  if (u.pathname === "/prototype/mock.js") { res.setHeader("content-type", TYPES[".js"]); return res.end(MOCK_JS()); }
  for (const root of [DESIGN, PUBLIC]) {
    let p = path.join(root, decodeURIComponent(u.pathname));
    if (p.endsWith(path.sep)) p = path.join(p, "index.html");
    if (p.startsWith(root) && fs.existsSync(p) && fs.statSync(p).isFile()) {
      res.setHeader("content-type", TYPES[path.extname(p)] || "application/octet-stream");
      return res.end(fs.readFileSync(p));
    }
  }
  res.statusCode = 404;
  res.end("not found");
}).listen(PORT, () => console.log(`prototype: http://localhost:${PORT}/prototype/   kit: http://localhost:${PORT}/prototype/kit.html`));
