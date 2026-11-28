// Flower Feed profiles and forum avatars over the real worker's WebSocket protocol.
// Runs in a disposable SQLite shop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import * as runtime from "miniflare";
import { cleanAv } from "../src/avatars.ts";
import { cleanLinks, cleanName } from "../src/profiles.ts";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const drawing = (bg = "dcefff") => `c:${bg}:` + ".".repeat(120) + "kkrrrrkk" + ".".repeat(128);

test("forum avatars: presets and 16 x 16 drawings only", () => {
  assert.equal(cleanAv("bee"), "bee");
  assert.equal(cleanAv(drawing()), drawing());
  assert.equal(cleanAv("custom"), ""); // the old prototype's local marker is not a picture
  assert.equal(cleanAv(drawing("123456")), ""); // backgrounds come from the fixed swatches
  assert.equal(cleanAv("c:dcefff:" + ".".repeat(256)), ""); // an empty board
  assert.equal(cleanAv("c:dcefff:" + "x".repeat(256)), ""); // outside the palette
  assert.equal(cleanAv(42), "");
});

test("profile names and friend links are tidied or refused", () => {
  assert.equal(cleanName("  小葵<b>  "), "小葵 b");
  assert.equal(cleanName("一二三四五六七八九十一二三"), "一二三四五六七八九十一二");
  assert.equal(cleanName("   "), "");
  assert.deepEqual(cleanLinks([{ name: "我的小站", url: "https://example.com/a" }, { name: "B", url: "http://b.example" }]),
    [{ name: "我的小站", url: "https://example.com/a" }, { name: "B", url: "http://b.example/" }]);
  assert.equal(cleanLinks([{ name: "x", url: "javascript:alert(1)" }]), null);
  assert.equal(cleanLinks([{ name: "", url: "https://example.com" }]), null);
  assert.equal(cleanLinks([{ name: "x", url: "not a url" }]), null);
  assert.equal(cleanLinks(Array.from({ length: 9 }, (_, i) => ({ name: "l" + i, url: "https://example.com" }))), null);
  assert.deepEqual(cleanLinks([]), []);
});

async function connect(mf, name) {
  const response = await mf.dispatchFetch("http://shop/ws", { headers: { Upgrade: "websocket" } });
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
  ws.send(JSON.stringify({ type: "hello", vid: `feed-test-${crypto.randomUUID()}`, name }));
  const welcome = await wait((m) => m.type === "welcome");
  return {
    ws, welcome, wait, messages,
    async feed(op, fields = {}) {
      const req = fields.req ?? crypto.randomUUID();
      ws.send(JSON.stringify({ type: "feed", op, ...fields, req }));
      return wait((m) => m.type === "feed-result" && m.req === req);
    },
  };
}

test("profiles show a player's avatar, hung charms and posts; avatar changes reach old posts", { timeout: 120000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "flower-feed-"));
  let mf;
  const clients = [];
  try {
    execFileSync(process.execPath, [resolve("node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--outdir", dir], { stdio: "pipe" });
    const code = await readFile(join(dir, "index.js"), "utf8");
    const options = {
      name: "feed-tests", modules: true, modulesRoot: dir, script: code, compatibilityDate: "2025-03-01",
      bindings: { SHOP_ID: "isolated-feed", X_CLIENT_ID: "test", X_CLIENT_SECRET: "test-secret", OWNER_X: "testkeeper" },
      durableObjects: { FLOWER_SHOP: { className: "FlowerShopDO", useSQLite: true } },
    };
    mf = new runtime.Miniflare(runtime.convertV4MiniflareOptions ? runtime.convertV4MiniflareOptions(options) : options);
    const a = await connect(mf, "小葵");
    const b = await connect(mf, "momo");
    clients.push(a, b);

    // an empty profile of my own, before I have posted or chosen anything
    const empty = await a.feed("profile");
    assert.equal(empty.error, undefined);
    assert.equal(empty.profile.author.id, "me");
    assert.equal(empty.profile.author.name, "小葵");
    assert.equal(empty.profile.author.av, "");
    assert.deepEqual(empty.profile.charms, []);
    assert.deepEqual(empty.profile.links, []);
    assert.deepEqual(empty.posts, []);

    // a post made with a preset (the way existing clients post) keeps that preset as its avatar
    assert.equal((await a.feed("post", { text: "第一条", av: "bee" })).error, undefined);
    let seen = (await b.feed("list")).posts[0];
    assert.equal(seen.author.av, "bee");

    // choosing a drawn avatar: refused when it is not a picture, otherwise shown on old posts too
    assert.ok((await a.feed("avatar", { av: "custom" })).error);
    const set = await a.feed("avatar", { av: drawing() });
    assert.equal(set.av, drawing());
    await b.wait((m) => m.type === "feed-update" && m.op === "avatar"); // others refresh
    seen = (await b.feed("list")).posts[0];
    assert.equal(seen.author.av, drawing());

    // someone else's profile, opened from their post; it says nothing about them beyond the short tag
    await a.ws.send(JSON.stringify({ type: "buy", item: "drink:latte" }));
    await a.wait((m) => m.type === "perks");
    const other = await b.feed("profile", { of: seen.id });
    assert.equal(other.error, undefined);
    assert.equal(other.profile.author.name, "小葵");
    assert.match(other.profile.author.id, /^#[0-9a-f]{6}$/);
    assert.equal(other.profile.author.av, drawing());
    assert.deepEqual(other.profile.charms, ["latte"]);
    assert.equal(other.posts.length, 1);
    assert.equal(other.posts[0].text, "第一条");
    // replies lead to their author too
    assert.equal((await b.feed("reply", { id: seen.id, text: "好看" })).error, undefined);
    const reply = (await a.feed("list")).posts[0].replies[0];
    const momo = await a.feed("profile", { of: reply.id });
    assert.equal(momo.profile.author.name, "momo");
    assert.deepEqual(momo.posts, []);
    assert.ok((await b.feed("profile", { of: 999999 })).error);

    // back to a preset; a reconnect still finds it
    assert.equal((await a.feed("avatar", { av: "snail" })).av, "snail");
    assert.equal((await a.feed("profile")).profile.author.av, "snail");
    // editing my profile in one go: name and friend links (in my order); others hear about it and see it
    b.messages.length = 0;
    const links = [{ name: "小葵的花园", url: "https://example.com/garden" }, { name: "相册", url: "https://example.com/photos" }];
    assert.equal((await a.feed("save", { name: "向日葵", links, av: "bud" })).error, undefined);
    await b.wait((m) => m.type === "feed-update" && m.op === "save");
    const after = await b.feed("profile", { of: seen.id });
    assert.equal(after.profile.author.name, "向日葵");
    assert.equal(after.profile.author.av, "bud");
    assert.deepEqual(after.profile.links, links);
    assert.equal(after.posts[0].author.name, "向日葵"); // older posts carry the new name too
    // reordering and removing; a bad entry is refused and changes nothing
    assert.equal((await a.feed("save", { links: [links[1]] })).error, undefined);
    assert.ok((await a.feed("save", { links: [links[0], { name: "x", url: "ftp://example.com" }] })).error);
    assert.ok((await a.feed("save", { name: "  " })).error);
    const mine = await a.feed("profile");
    assert.deepEqual(mine.profile.links, [links[1]]);
    assert.equal(mine.profile.author.name, "向日葵");
    // it is mine alone: someone else saving only changes their own profile
    assert.equal((await b.feed("save", { name: "momo2" })).error, undefined);
    assert.equal((await b.feed("profile", { of: seen.id })).profile.author.name, "向日葵");
    // and it is still there after reconnecting
    a.ws.close();
    const a2 = await connect(mf, "访客");
    clients.push(a2);
    assert.equal((await a2.feed("profile", { of: seen.id })).profile.author.name, "向日葵");

    // reading a profile is not news for everyone else
    b.messages.length = 0;
    await a2.feed("profile", { of: seen.id });
    await delay(200);
    assert.equal(b.messages.filter((m) => m.type === "feed-update").length, 0);
  } finally {
    for (const c of clients) { try { c.ws.close(); } catch {} }
    if (mf) await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
