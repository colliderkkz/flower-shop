import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import * as runtime from "miniflare";
import { TEMPLATES, SEASONS, seasonAt } from "../src/templates.ts";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const flowers = TEMPLATES.filter((t) => t.kind === "flower");

test("calendar seasons respect timezone offsets at month boundaries", () => {
  for (const [month, expected] of [[0, "winter"], [2, "spring"], [5, "summer"], [8, "autumn"], [11, "winter"]]) {
    assert.equal(seasonAt(Date.UTC(2026, month, 15)), expected);
  }
  const boundary = Date.UTC(2026, 2, 1, 0, 30);
  assert.equal(seasonAt(boundary, 480), "winter"); // still February in UTC-8
  assert.equal(seasonAt(boundary, -540), "spring"); // March in UTC+9
});

test("each seasonal set has tagged art and card details", () => {
  for (const season of SEASONS) assert.ok(flowers.filter((t) => t.season === season).length >= 3);
  for (const t of flowers) {
    assert.equal(t.art.length, 165);
    assert.match(t.art, /^[0-9a-f]+$/);
    assert.ok(t.rare >= 1 && t.rare <= 3);
    assert.ok(t.lang);
  }
});

function ownerCookie() {
  // Fake credentials used only inside the disposable runtime below.
  const body = Buffer.from(JSON.stringify({
    id: "test-owner", handle: "testkeeper", name: "测试店主", avatar: "", exp: Date.now() + 3600_000,
  })).toString("base64url");
  const signature = createHmac("sha256", "flower-session:test-secret").update(body).digest("base64url");
  return `fs_user=${body}.${signature}`;
}

async function connect(mf, owner = false) {
  const response = await mf.dispatchFetch("http://shop/ws", {
    headers: { Upgrade: "websocket", ...(owner ? { Cookie: ownerCookie() } : {}) },
  });
  assert.equal(response.status, 101);
  const ws = response.webSocket;
  ws.accept();
  const messages = [];
  ws.addEventListener("message", (event) => messages.push(JSON.parse(event.data)));
  const wait = async (predicate) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      const i = messages.findIndex(predicate);
      if (i !== -1) return messages.splice(i, 1)[0];
      await delay(20);
    }
    throw new Error("Timed out waiting for a WebSocket reply");
  };
  ws.send(JSON.stringify({ type: "hello", vid: `season-test-${crypto.randomUUID()}`, name: owner ? "店主" : "访客" }));
  const welcome = await wait((m) => m.type === "welcome");
  let lastAction = 0, lastPlant = 0;
  return {
    ws, welcome,
    async feed(op, fields = {}) {
      const req = fields.req ?? crypto.randomUUID();
      ws.send(JSON.stringify({type: "feed", op, ...fields, req}));
      return wait(m => m.type === "feed-result" && m.req === req);
    },
    async config(config) {
      messages.length = 0;
      ws.send(JSON.stringify({ type: "config", config }));
      return wait((m) => m.type === "state" || m.type === "error");
    },
    // send anything and wait for the first reply that matches
    async request(data, predicate) {
      messages.length = 0;
      ws.send(JSON.stringify(data));
      return wait(predicate);
    },
    async action(data) {
      await delay(Math.max(0, 650 - (Date.now() - lastAction), data.type === "plant" ? 4050 - (Date.now() - lastPlant) : 0));
      messages.length = 0;
      ws.send(JSON.stringify({ timezoneOffset: 0, ...data }));
      lastAction = Date.now();
      const r = await wait((m) => m.type === "error" || (m.type === "state" && m.event?.actor === welcome.you.sid && m.event.kind === data.type));
      if (data.type === "plant" && r.type === "state") lastPlant = Date.now();
      return r;
    },
  };
}

test("greenhouse rules hold over the real worker's WebSocket protocol", { timeout: 90000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "flower-seasons-"));
  let mf;
  const clients = [];
  try {
    execFileSync(process.execPath, [resolve("node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--outdir", dir], { stdio: "pipe" });
    const code = await readFile(join(dir, "index.js"), "utf8");
    const options = {
      name: "season-tests", modules: true, modulesRoot: dir, script: code,
      compatibilityDate: "2025-03-01",
      bindings: { SHOP_ID: "isolated-test", X_CLIENT_ID: "test", X_CLIENT_SECRET: "test-secret", OWNER_X: "testkeeper" },
      durableObjects: { FLOWER_SHOP: { className: "FlowerShopDO", useSQLite: true } },
    };
    mf = new runtime.Miniflare(runtime.convertV4MiniflareOptions ? runtime.convertV4MiniflareOptions(options) : options);
    const owner = await connect(mf, true), guest = await connect(mf);
    clients.push(owner, guest);
    assert.equal(owner.welcome.you.isOwner, true);
    const original = owner.welcome.state.plants;
    assert.equal(original.length, 22); // three starter flowers and nineteen fixtures
    assert.equal(original.find((p) => p.art === flowers.find((t) => t.key === "lily").art).season, "spring");

    // two ordinary floors; the greenhouse is always the floor on top of them (here 3F, y = 32)
    const house = { floors: 2, width: 480, greenhouse: true };
    const open = Object.fromEntries(["flower", "jelly", "furniture"].map((k) => [k, { on: true, draw: true, only: null }]));
    const configure = (h) => owner.config({ ...open, house: h });
    assert.deepEqual(owner.welcome.state.config.house, { floors: 7, stories: 8, width: 320, greenhouse: 8, windows: {} }); // the default: 8F
    // settings saved before: a greenhouse on the top floor stays; one lower down gets a new floor on top instead
    assert.equal((await configure({ stories: 8, width: 480, greenhouse: 99 })).state.config.house.greenhouse, 8);
    assert.deepEqual((await configure({ stories: 8, width: 480, greenhouse: 3 })).state.config.house, { floors: 8, stories: 9, width: 480, greenhouse: 9, windows: {} });
    assert.deepEqual((await configure({ floors: 11, width: 480, greenhouse: true })).state.config.house.stories, 12);
    assert.deepEqual((await configure({ floors: 12, width: 480, greenhouse: true })).state.config.house.floors, 11); // 12 floors at most
    assert.equal((await configure(house)).state.config.house.greenhouse, 3);
    assert.equal((await guest.config({ house })).code, "owner");

    const starter = original.find((p) => p.kind === "flower" && p.status === "bloom");
    // Exercise feed ownership on the same signed-in and guest sockets as the live shop.
    const message = { text: "测试分享", plant: starter.id, req: crypto.randomUUID() };
    assert.equal((await owner.feed("post", message)).error, undefined);
    assert.equal((await owner.feed("post", message)).error, undefined);
    const shared = (await guest.feed("list")).posts;
    assert.equal(shared.length, 1);
    const post = shared[0];
    assert.equal(post.author.handle, "testkeeper");
    assert.equal(post.flower.id, starter.id);
    assert.ok((await guest.feed("delete", {id: post.id})).error);
    assert.equal((await guest.feed("reply", {id: post.id, text: "开花啦"})).error, undefined);
    await guest.feed("like", {id: post.id, on: true});
    await guest.feed("like", {id: post.id, on: true});
    const mine = (await owner.feed("list", {mine: true})).posts[0];
    assert.equal(mine.likes, 1);
    assert.equal(mine.replies[0].text, "开花啦");
    assert.equal((await guest.feed("list", {mine: true})).posts.length, 0);
    await owner.feed("delete", {id: post.id});
    assert.equal((await guest.feed("list")).posts.length, 0);
    assert.equal((await guest.action({ type: "claim", id: starter.id })).type, "state");
    const moved = await guest.action({ type: "relocate", id: starter.id, x: 445, y: 32 });
    assert.equal(moved.code, "greenhouse");

    const current = seasonAt(Date.now());
    const on = flowers.find((t) => t.season === current);
    const off = flowers.find((t) => t.season !== current);
    const plant = (client, art, x, y, extra = {}) => client.action({ type: "plant", kind: "flower", art, x, y, ...extra });
    // a guest who never bought anything: other seasons need seeds, and the greenhouse is closed
    assert.equal((await plant(guest, off.art, 350, 172)).code, "seeds");
    assert.equal((await plant(owner, off.art, 350, 172)).code, "season");
    assert.equal((await plant(guest, off.art, 350, 32)).code, "greenhouse");
    assert.equal((await plant(guest, on.art, 350, 32)).code, "greenhouse");
    const bought = await guest.request({ type: "buy", item: `seeds:${off.season}` }, (m) => m.type === "perks" || m.type === "error");
    assert.equal(bought.type, "perks");
    assert.deepEqual(bought.perks.seeds, [off.season]);
    assert.equal(bought.perks.greenhouse, true);
    assert.equal(bought.greenhouseNow, true);
    assert.equal((await plant(guest, off.art, 350, 172)).code, "season");
    const grown = await plant(guest, off.art, 350, 32);
    assert.equal(grown.type, "state");
    const offId = grown.event.id;
    assert.equal(grown.state.plants.find((p) => p.id === offId).season, off.season);
    assert.equal((await guest.action({ type: "relocate", id: offId, x: 350, y: 172 })).code, "season");
    assert.equal((await guest.action({ type: "relocate", id: offId, x: 370, y: 32 })).type, "state");
    // more ordinary floors lift the greenhouse and everything in it; fewer bring it back down
    const lifted = (await configure({ ...house, floors: 4 })).state;
    assert.equal(lifted.config.house.greenhouse, 5);
    assert.equal(lifted.plants.find((p) => p.id === offId).y, 32 - 2 * 70);
    const lowered = (await configure(house)).state;
    assert.equal(lowered.plants.find((p) => p.id === offId).y, 32);
    assert.equal((await plant(guest, on.art, 350, 172)).type, "state");
    // Sending a forged season must not change a preset's own season.
    assert.equal((await plant(guest, off.art, 380, 172, { season: current })).code, "season");

    const custom = "0".repeat(150) + "333" + "0".repeat(12);
    assert.equal((await plant(guest, custom, 380, 172)).code, "season-tag");
    assert.equal((await plant(guest, custom, 380, 172, { season: "anything" })).code, "season-tag");
    assert.equal((await plant(guest, custom, 380, 172, { season: off.season })).code, "season");
    const drawn = await plant(guest, custom, 380, 172, { season: current });
    assert.equal(drawn.type, "state");
    assert.equal(drawn.state.plants.find((p) => p.id === drawn.event.id).season, current);

    // Furniture remains independent of the flower calendar.
    assert.equal((await owner.action({ type: "plant", kind: "furniture", deco: "clock", x: 430, y: 145 })).type, "state");
    await owner.config({ ...open, flower: { on: true, draw: false, only: [on.key] }, house });
    assert.equal((await plant(guest, custom, 410, 172, { season: current })).code, "art");
    assert.equal((await plant(guest, on.art, 410, 172)).type, "state");
    // no greenhouse: 3F is an ordinary floor again, and out-of-season flowers have nowhere to go
    assert.equal((await configure({ ...house, floors: 3, greenhouse: false })).state.config.house.greenhouse, 0);
    assert.equal((await plant(guest, off.art, 410, 32)).code, "season");
    const state = (await configure({ stories: 8, width: 480 })).state;
    assert.equal(state.config.house.greenhouse, 8);
    assert.equal(state.plants.find((p) => p.id === offId).y, 172 - 7 * 70 + 0); // back in the greenhouse, now 8F
    for (const p of original) assert.ok(state.plants.some((q) => q.id === p.id && q.art === p.art && q.deco === p.deco));
  } finally {
    for (const c of clients) { try { c.ws.close(); } catch {} }
    if (mf) await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
