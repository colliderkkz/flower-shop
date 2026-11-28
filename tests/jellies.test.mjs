// Jellyfish in tanks: the rules in src/jellies.ts against a real SQLite database, and the same over the
// worker's WebSocket protocol in a disposable shop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import * as runtime from "miniflare";
import { TEMPLATES } from "../src/templates.ts";
import {
  JellyError, handleJelly, initJellies, migrateLegacyJellies, migratedPlantIds, readJellies, seedShopJelly, tankBusy, tankCapacities,
} from "../src/jellies.ts";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const jellyArt = (key) => TEMPLATES.find((t) => t.key === key).art;

// the Durable Object's sql.exec(), on node's SQLite
function memorySql() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, val INTEGER)");
  return {
    db,
    exec(query, ...args) {
      if (!args.length && query.split(";").filter((q) => q.trim()).length > 1) {
        db.exec(query);
        return { toArray: () => [], one: () => undefined };
      }
      const rows = db.prepare(query).all(...args);
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
}

const tank = (id, x, y) => ({ id, deco: "tank", x, y });
const legacy = (id, x, y, extra = {}) => ({ id, kind: "jelly", x, y, art: jellyArt("jelly-moon"), owner: "aaaaaa" + id, plantedBy: "旧主" + id, plantedAt: 1000 + id, note: "字条" + id, pot: 0, ...extra });

test("old floating jellyfish move into tanks without losing anything, and only once", () => {
  const sql = memorySql();
  initJellies(sql);
  // 1F has two tanks, 2F has one, 3F has none
  const tanks = [tank(1, 96, 172), tank(2, 250, 172), tank(3, 100, 102)];
  const old = [
    legacy(10, 240, 150), legacy(11, 245, 150), legacy(12, 60, 150), // 1F: near tank 2, tank 2, tank 1
    legacy(13, 100, 80), // 2F
    legacy(14, 100, 10, { art: "1".repeat(132) }), // 3F, no tank there; hand-drawn
  ];
  assert.equal(migrateLegacyJellies(sql, old, tanks), 5);
  const all = readJellies(sql);
  const at = (legacyId) => sql.exec("SELECT * FROM jellies WHERE legacy_plant_id = ?", legacyId).one();
  assert.equal(at(10).tank_id, 2);
  assert.equal(at(11).tank_id, 2);
  assert.equal(at(12).tank_id, 1);
  assert.equal(at(13).tank_id, 3);
  assert.equal(at(14).tank_id, 0); // waits for its keeper to pick a tank; no tank is put in the room
  assert.equal(at(14).species, "custom");
  // everything the old row said is kept
  const r = at(10);
  assert.equal(r.owner, "aaaaaa10");
  assert.equal(r.adopter, "旧主10");
  assert.equal(r.adopted_at, 1010);
  assert.equal(r.art, jellyArt("jelly-moon"));
  assert.equal(r.species, "jelly-moon");
  assert.equal(r.name, "海月水母");
  assert.deepEqual(JSON.parse(r.data).legacy, { x: 240, y: 150, note: "字条10", pot: 0, plantedBy: "旧主10", plantedAt: 1010 });
  assert.deepEqual([...migratedPlantIds(sql)].sort(), [10, 11, 12, 13, 14]);
  assert.equal(all.length, 5);
  assert.equal(all[0].keeper, "aaaa10".slice(-6)); // only the last six characters of the owner id are shared
  // running it again adds nothing; a tank that filled up is not overfilled by later runs
  assert.equal(migrateLegacyJellies(sql, old, tanks), 0);
  assert.equal(readJellies(sql).length, 5);
  const more = [legacy(20, 250, 150), legacy(21, 250, 150), legacy(22, 250, 150)];
  migrateLegacyJellies(sql, more, tanks);
  const counts = tankCapacities(sql, tanks);
  assert.equal(counts[2], 4);
  const in2 = readJellies(sql).filter((j) => j.tank === 2).length;
  assert.ok(in2 <= 4);
});

test("adopting, naming and moving follow the keeper, the tank's room and its own capacity", () => {
  const sql = memorySql();
  initJellies(sql);
  const tanks = [tank(1, 96, 172), tank(2, 250, 172)];
  seedShopJelly(sql, tanks);
  seedShopJelly(sql, tanks); // once only
  const shop = readJellies(sql);
  assert.equal(shop.length, 1);
  assert.equal(shop[0].tank, 1);
  assert.equal(shop[0].adopter, "花铺");

  const me = { owner: "bbbbbbbbbbbb", name: "小葵" };
  const you = { owner: "cccccccccccc", name: "momo" };
  const art = jellyArt("jelly-pink");
  const a = handleJelly(sql, me, { op: "adopt", tank: 1, name: "泡泡" }, tanks, art);
  assert.equal(a.name, "泡泡");
  const b = handleJelly(sql, me, { op: "adopt", tank: 1 }, tanks, art);
  assert.equal(b.name, "粉水母"); // unnamed: called after its kind
  handleJelly(sql, you, { op: "adopt", tank: 1 }, tanks, art);
  assert.throws(() => handleJelly(sql, you, { op: "adopt", tank: 1 }, tanks, art), JellyError); // 4 of 4
  // no limit on how many one player keeps: the other tank still takes theirs
  for (let i = 0; i < 4; i++) handleJelly(sql, me, { op: "adopt", tank: 2 }, tanks, art);
  assert.throws(() => handleJelly(sql, me, { op: "adopt", tank: 2 }, tanks, art), /tank-full/);
  // a tank can hold more when its own capacity says so
  sql.exec("INSERT INTO jelly_tanks (plant_id, capacity) VALUES (2, 6)");
  handleJelly(sql, me, { op: "adopt", tank: 2 }, tanks, art);
  assert.equal(tankCapacities(sql, tanks)[2], 6);

  assert.throws(() => handleJelly(sql, you, { op: "rename", id: a.id, name: "我的" }, tanks, null), /owner/);
  assert.throws(() => handleJelly(sql, me, { op: "rename", id: a.id, name: "  " }, tanks, null), /name/);
  assert.equal(handleJelly(sql, me, { op: "rename", id: a.id, name: "泡泡二号" }, tanks, null).name, "泡泡二号");
  // the shop's own jellyfish: only the shop owner
  assert.throws(() => handleJelly(sql, me, { op: "rename", id: shop[0].id, name: "x" }, tanks, null), /owner/);
  assert.equal(handleJelly(sql, { owner: "dddddddddddd", name: "店主", isOwner: true }, { op: "rename", id: shop[0].id, name: "小粉粉" }, tanks, null).name, "小粉粉");

  assert.throws(() => handleJelly(sql, me, { op: "move", id: a.id, tank: 1 }, tanks, null), /same-tank/);
  handleJelly(sql, me, { op: "move", id: a.id, tank: 2 }, tanks, null);
  assert.throws(() => handleJelly(sql, me, { op: "move", id: b.id, tank: 2 }, tanks, null), /tank-full/); // 6 of 6
  assert.throws(() => handleJelly(sql, me, { op: "move", id: a.id, tank: 99 }, tanks, null), /tank/);
  assert.equal(readJellies(sql).find((j) => j.id === a.id).tank, 2);
  assert.ok(tankBusy(sql, 1));
  assert.ok(!tankBusy(sql, 3));
  assert.throws(() => handleJelly(sql, { owner: "", name: "" }, { op: "adopt", tank: 1 }, tanks, art), /owner/);
});

function ownerCookie() {
  // Fake credentials used only inside the disposable runtime below.
  const body = Buffer.from(JSON.stringify({ id: "test-owner", handle: "testkeeper", name: "测试店主", avatar: "", exp: Date.now() + 3600_000 })).toString("base64url");
  const signature = createHmac("sha256", "flower-session:test-secret").update(body).digest("base64url");
  return `fs_user=${body}.${signature}`;
}
async function connect(mf, owner = false) {
  const response = await mf.dispatchFetch("http://shop/ws", { headers: { Upgrade: "websocket", ...(owner ? { Cookie: ownerCookie() } : {}) } });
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
  ws.send(JSON.stringify({ type: "hello", vid: `jelly-test-${crypto.randomUUID()}`, name: owner ? "店主" : "访客" }));
  const welcome = await wait((m) => m.type === "welcome");
  return {
    ws, welcome, wait, messages,
    async send(data) {
      await delay(4100); // under the action limits
      messages.length = 0;
      ws.send(JSON.stringify({ timezoneOffset: 0, ...data }));
      return wait((m) => m.type === "error" || (m.type === "state" && m.event));
    },
  };
}

test("jellyfish over the WebSocket: adopt, everyone sees it, keeper-only changes, moving, tank removal", { timeout: 180000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "flower-jelly-"));
  let mf;
  const clients = [];
  try {
    execFileSync(process.execPath, [resolve("node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--outdir", dir], { stdio: "pipe" });
    const code = await readFile(join(dir, "index.js"), "utf8");
    const options = {
      name: "jelly-tests", modules: true, modulesRoot: dir, script: code, compatibilityDate: "2025-03-01",
      bindings: { SHOP_ID: "isolated-jelly", X_CLIENT_ID: "test", X_CLIENT_SECRET: "test-secret", OWNER_X: "testkeeper" },
      durableObjects: { FLOWER_SHOP: { className: "FlowerShopDO", useSQLite: true } },
    };
    mf = new runtime.Miniflare(runtime.convertV4MiniflareOptions ? runtime.convertV4MiniflareOptions(options) : options);
    const owner = await connect(mf, true);
    const guest = await connect(mf);
    const other = await connect(mf);
    clients.push(owner, guest, other);
    const st = guest.welcome.state;
    const builtIn = st.plants.find((p) => p.deco === "tank");
    assert.ok(builtIn);
    assert.equal(st.tanks[builtIn.id], 4);
    // the built-in tank keeps its swimmer: the shop's own jellyfish
    assert.deepEqual(st.jellies.map((j) => [j.tank, j.adopter, j.species]), [[builtIn.id, "花铺", "jelly-pink"]]);
    assert.ok(!st.plants.some((p) => p.kind === "jelly"));

    // no more jellyfish in the air
    assert.equal((await guest.send({ type: "plant", kind: "jelly", art: TEMPLATES.find((t) => t.kind === "jelly").art, x: 200, y: 140 })).code, "jelly");

    // adopt one; everyone hears about it
    const adopted = await guest.send({ type: "jelly", op: "adopt", tank: builtIn.id, art: jellyArt("jelly-lantern"), name: "灯灯" });
    assert.equal(adopted.event.op, "adopt");
    const mine = adopted.state.jellies.find((j) => j.id === adopted.event.id);
    assert.equal(mine.name, "灯灯");
    assert.equal(mine.species, "jelly-lantern");
    assert.equal(mine.keeper, guest.welcome.you.owner.slice(-6));
    assert.equal(mine.mood, 80);
    assert.equal(mine.fullness, 80);
    const seen = await other.wait((m) => m.type === "state" && m.event?.kind === "jelly");
    assert.ok(seen.state.jellies.some((j) => j.id === mine.id));
    assert.ok(seen.state.ledger.some((e) => e.kind === "adopt" && e.target === "灯灯"));

    // someone else may look but not touch
    assert.equal((await other.send({ type: "jelly", op: "rename", id: mine.id, name: "我的" })).code, "owner");
    assert.equal((await other.send({ type: "jelly", op: "move", id: mine.id, tank: builtIn.id })).code, "owner");
    assert.equal((await guest.send({ type: "jelly", op: "rename", id: mine.id, name: "灯笼" })).state.jellies.find((j) => j.id === mine.id).name, "灯笼");

    // a second tank on 1F (the owner places it from 装饰), and the jellyfish moves over
    const placed = await owner.send({ type: "plant", kind: "furniture", deco: "tank", x: 270, y: 172 });
    assert.equal(placed.type, "state");
    const second = placed.event.id;
    assert.equal(placed.state.tanks[second], 4);
    const moved = await guest.send({ type: "jelly", op: "move", id: mine.id, tank: second });
    assert.equal(moved.state.jellies.find((j) => j.id === mine.id).tank, second);
    // a tank with jellyfish in it cannot be taken away, not even by the shop owner; an empty one can
    assert.equal((await owner.send({ type: "remove", id: second })).code, "tank-busy");
    await guest.send({ type: "jelly", op: "move", id: mine.id, tank: builtIn.id });
    assert.equal((await owner.send({ type: "remove", id: second })).type, "state");
    // moving a tank: its jellyfish come along (they belong to the tank, not to a spot)
    const relocated = await owner.send({ type: "relocate", id: builtIn.id, x: 280, y: 172 });
    assert.equal(relocated.type, "state");
    assert.equal(relocated.state.jellies.filter((j) => j.tank === builtIn.id).length, 2);
  } finally {
    for (const c of clients) { try { c.ws.close(); } catch {} }
    if (mf) await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
