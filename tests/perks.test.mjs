// The counter café over the real worker's WebSocket protocol: drinks and their charms, seed packs,
// and the owner letting visitors into the greenhouse. Runs in a disposable SQLite shop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import * as runtime from "miniflare";
import { TEMPLATES, seasonAt } from "../src/templates.ts";
import { DRINKS, cleanPerks, seasonPlantable } from "../src/perks.ts";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const flowers = TEMPLATES.filter((t) => t.kind === "flower");

test("drink art is 12 wide in the charm palette, and stored perks are tidied", () => {
  assert.equal(DRINKS.length, 8);
  for (const d of DRINKS) for (const row of d.art) assert.match(row, /^[.kwmsSgGlbBcrRpPyYoOnNvV]{12}$/);
  const p = cleanPerks({ purchases: -3, seeds: ["winter", "bogus", "winter"], charms: { latte: 2, nope: 4, cocoa: 0 }, shown: ["latte", "latte", "cocoa", "x"] });
  assert.deepEqual(p, { purchases: 0, seeds: ["winter"], charms: { latte: 2 }, shown: ["latte"], granted: false });
  assert.equal(seasonPlantable(p, false, "winter", "autumn"), false); // seeds but no greenhouse yet
  assert.equal(seasonPlantable({ ...p, purchases: 1 }, false, "winter", "autumn"), true);
  assert.equal(seasonPlantable({ ...p, granted: true, seeds: [] }, false, "winter", "autumn"), false);
  assert.equal(seasonPlantable(p, false, "autumn", "autumn"), true);
});

function ownerCookie() {
  // Fake credentials used only inside the disposable runtime below.
  const body = Buffer.from(JSON.stringify({ id: "test-owner", handle: "testkeeper", name: "测试店主", avatar: "", exp: Date.now() + 3600_000 })).toString("base64url");
  const signature = createHmac("sha256", "flower-session:test-secret").update(body).digest("base64url");
  return `fs_user=${body}.${signature}`;
}

async function connect(mf, { owner = false, vid = `perks-test-${crypto.randomUUID()}` } = {}) {
  const response = await mf.dispatchFetch("http://shop/ws", { headers: { Upgrade: "websocket", ...(owner ? { Cookie: ownerCookie() } : {}) } });
  assert.equal(response.status, 101);
  const ws = response.webSocket;
  ws.accept();
  const messages = [];
  ws.addEventListener("message", (e) => messages.push(JSON.parse(e.data)));
  const wait = async (predicate) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      const i = messages.findIndex(predicate);
      if (i !== -1) return messages.splice(i, 1)[0];
      await delay(20);
    }
    throw new Error("Timed out waiting for a WebSocket reply");
  };
  ws.send(JSON.stringify({ type: "hello", vid, name: owner ? "店主" : "访客" }));
  const welcome = await wait((m) => m.type === "welcome");
  let last = 0;
  return {
    ws, welcome, wait, messages,
    async request(data, predicate = (m) => m.type === "perks" || m.type === "error") {
      await delay(Math.max(0, 4100 - (Date.now() - last))); // under both the buy and the plant limits
      messages.length = 0;
      ws.send(JSON.stringify({ timezoneOffset: 0, ...data }));
      last = Date.now();
      return wait(predicate);
    },
  };
}

test("drinks, charms, seed packs and greenhouse passes over the WebSocket", { timeout: 120000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "flower-perks-"));
  let mf;
  const clients = [];
  try {
    execFileSync(resolve("node_modules/.bin/wrangler"), ["deploy", "--dry-run", "--outdir", dir], { stdio: "pipe" });
    const code = await readFile(join(dir, "index.js"), "utf8");
    const options = {
      name: "perks-tests", modules: true, modulesRoot: dir, script: code, compatibilityDate: "2025-03-01",
      bindings: { SHOP_ID: "isolated-perks", X_CLIENT_ID: "test", X_CLIENT_SECRET: "test-secret", OWNER_X: "testkeeper" },
      durableObjects: { FLOWER_SHOP: { className: "FlowerShopDO", useSQLite: true } },
    };
    mf = new runtime.Miniflare(runtime.convertV4MiniflareOptions ? runtime.convertV4MiniflareOptions(options) : options);

    const menu = await (await mf.dispatchFetch("http://shop/api/drinks")).json();
    assert.equal(menu.drinks.length, 8);
    assert.ok(menu.pal.k && menu.ring.length === 3);

    const owner = await connect(mf, { owner: true });
    const vid = `perks-test-${crypto.randomUUID()}`;
    const buyer = await connect(mf, { vid });
    const guest = await connect(mf);
    clients.push(owner, buyer, guest);
    assert.equal(owner.welcome.perks.greenhouse, true); // the owner always may
    assert.equal(buyer.welcome.perks.greenhouse, false);
    assert.equal(buyer.welcome.perks.purchases, 0);

    // a drink: one charm, hung straight away, and the greenhouse opens
    const latte = await buyer.request({ type: "buy", item: "drink:latte" });
    assert.equal(latte.type, "perks");
    assert.deepEqual(latte.bought, { kind: "drink", key: "latte", first: true });
    assert.equal(latte.greenhouseNow, true);
    assert.deepEqual(latte.perks.charms, { latte: 1 });
    assert.deepEqual(latte.perks.shown, ["latte"]);
    // everyone else sees the charm on the buyer
    const seen = await owner.wait((m) => m.type === "peer" && m.peer.sid === buyer.welcome.you.sid && m.peer.charms.length > 0);
    assert.deepEqual(seen.peer.charms, ["latte"]);
    const again = await buyer.request({ type: "buy", item: "drink:latte" });
    assert.equal(again.perks.charms.latte, 2);
    assert.equal(again.greenhouseNow, false);
    assert.equal((await buyer.request({ type: "buy", item: "drink:caviar" })).code, "item");
    const current = seasonAt(Date.now());
    assert.equal((await buyer.request({ type: "buy", item: `seeds:${current}` })).type, "perks");
    assert.equal((await buyer.request({ type: "buy", item: `seeds:${current}` })).code, "have");
    // choose which charms hang; unknown or unowned ones are dropped
    const hung = await buyer.request({ type: "charms", shown: ["cocoa", "latte", "latte"] });
    assert.deepEqual(hung.perks.shown, ["latte"]);
    assert.deepEqual((await buyer.request({ type: "charms", shown: [] })).perks.shown, []);

    // the same browser comes back: everything is still there
    buyer.ws.close();
    const back = await connect(mf, { vid });
    clients.push(back);
    assert.equal(back.welcome.perks.charms.latte, 2);
    assert.equal(back.welcome.perks.purchases, 3); // 2 lattes + 1 seed pack; the rejected buys do not count

    // the greenhouse is the top floor by default (8F, y = 172 - 7 * 70)
    const on = flowers.find((t) => t.season === current);
    const gy = 172 - 7 * 70;
    assert.equal((await guest.request({ type: "plant", kind: "flower", art: on.art, x: 150, y: gy }, (m) => m.type === "error" || m.type === "state")).code, "greenhouse");
    // only the owner hands out passes
    assert.equal((await guest.request({ type: "grant", sid: guest.welcome.you.sid, on: true }, (m) => m.type === "error")).code, "owner");
    const grants = await owner.request({ type: "grants" }, (m) => m.type === "grants");
    assert.ok(grants.list.some((v) => v.sid === guest.welcome.you.sid && !v.granted && !v.bought));
    owner.ws.send(JSON.stringify({ type: "grant", sid: guest.welcome.you.sid, on: true }));
    const pass = await guest.wait((m) => m.type === "perks");
    assert.equal(pass.perks.greenhouse, true);
    assert.equal(pass.perks.purchases, 0);
    const planted = await guest.request({ type: "plant", kind: "flower", art: on.art, x: 150, y: gy }, (m) => m.type === "error" || m.type === "state");
    assert.equal(planted.type, "state");
    // a pass alone is not a seed pack
    const off = flowers.find((t) => t.season !== current);
    assert.equal((await guest.request({ type: "plant", kind: "flower", art: off.art, x: 180, y: gy }, (m) => m.type === "error" || m.type === "state")).code, "seeds");
  } finally {
    for (const c of clients) { try { c.ws.close(); } catch {} } // some are already closed
    if (mf) await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
