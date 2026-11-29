// The prototype's data layer: a pretend shop server in the browser.
// The prototype runs the real front end (public/index.html, app.js, feed.js); this file swaps the WebSocket for
// one that answers the same messages as src/index.ts and src/feed.ts with mock data, so nothing touches a real
// shop. serve.mjs puts window.__MOCK_STATE__ (the shop) and window.__MOCK_DRINKS__ (/api/drinks) in front of it.
// What you do here (drinks, charms, posts, avatars) is kept in this browser's localStorage (fs_proto_*).
(() => {
  "use strict";
  const STATE = window.__MOCK_STATE__;
  STATE.jellies = JSON.parse(localStorage.getItem("fs_proto_jellies") || "null") || STATE.jellies || [];
  const MENU = window.__MOCK_DRINKS__;
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const isOwner = /[?&]owner=1/.test(location.search);
  const ME = "proto0000me1"; // my owner id in the mock shop
  const SHOW_MAX = MENU.showMax;
  const isDrink = (k) => MENU.drinks.some((d) => d.key === k);
  const SEASONS = ["spring", "summer", "autumn", "winter"];

  // ---------- perks: what I bought at the counter ----------
  let perks = load("fs_proto_perks", { purchases: 0, seeds: [], charms: {}, shown: [], granted: false });
  perks.items = perks.items || {}; // the bag's consumables (src/items.ts)
  const ITEMS = MENU.items || [];
  const seenReqs = new Set(); // like the requests table: a repeated request id counts once
  const perksView = () => ({ ...perks, greenhouse: perks.purchases > 0 || perks.granted || isOwner });

  // ---------- the feed ----------
  const PEOPLE = {
    u1aaaaaa0001: { name: "小葵", av: "bud", charms: ["latte", "cocoa"], links: [{ name: "小葵的向日葵日记", url: "https://example.com/sunflower" }] },
    u2bbbbbb0002: { name: "momo", av: "bee", charms: ["matcha"] },
    u3cccccc0003: { name: "夜猫子", av: "snail", charms: [] },
    u4dddddd0004: { name: "阿蓝", av: "cloud", charms: ["americano", "strawberry", "osmanthus"] },
    u9eeeeee0009: { name: "豆豆", av: "chick", charms: [] },
  };
  const avatarOk = (v) => typeof v === "string" && (/^(bud|leaf|bee|chick|cloud|snail|bug|shroom)$/.test(v)
    || /^c:(ffe3ea|fff3c4|e3f4d6|dcefff|ece4ff|f4efe6):[.kwmsSgGlbBcrRpPyYoOnNvV]{256}$/.test(v) && /c:.{7}.*[^.]/.test(v));
  function flowerSnap(key) {
    const plants = STATE.plants.filter((p) => p.kind === "flower" && p.status === "bloom");
    const p = plants.find((q) => q.templateKey === key) || plants[0];
    return p ? { id: p.id, name: p.name || "小花", rare: 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy || "路人", floor: Math.floor((172 - p.y) / 70) + 1 } : null;
  }
  function seedFeed() {
    const now = Date.now(), m = 60_000;
    let id = 1;
    const items = [];
    const add = (author, at, body, extra = {}) => { const it = { id: id++, parent: 0, author, name: PEOPLE[author]?.name || "小园丁", handle: "", av: PEOPLE[author]?.av || "leaf", at, body, flower: null, ...extra }; items.push(it); return it; };
    const p1 = add("u1aaaaaa0001", now - 2 * m, "今天我的小花终于开啦！浇了三天水，早上一看已经冒出红色的花瓣了。", { flower: flowerSnap("rose") });
    add("u2bbbbbb0002", now - 1 * m, "好漂亮！我刚刚路过还给它浇了一下 ✿", { parent: p1.id });
    add("u4dddddd0004", now - 40_000, "红配白盆，好看", { parent: p1.id });
    add("u3cccccc0003", now - 3 * 60 * m, "深夜两点还在给大家的花浇水，花铺晚上的窗户真好看。\n晚安～");
    add(ME, now - 58 * m, "在温室种了一株冬天的水仙，等它慢慢长。", { name: "小园丁", flower: flowerSnap("narcissus") });
    add("u4dddddd0004", now - 26 * 60 * m, "花铺满了，我的郁金香被店里的猫叼回家了……留个纪念。");
    return { next: id, items, votes: { [p1.id]: ["u2bbbbbb0002", "u4dddddd0004", ME] }, flags: {} };
  }
  let feed = load("fs_proto_feed", null) || seedFeed();
  const avatars = load("fs_proto_avatars", {});
  const profiles = load("fs_proto_profiles", {}); // owner -> { name, links }
  const persist = () => { save("fs_proto_feed", feed); save("fs_proto_avatars", avatars); save("fs_proto_profiles", profiles); };
  const cleanLinks = (v) => Array.isArray(v) && v.length <= 8 && v.every((l) => l && typeof l.name === "string" && l.name.trim()
    && Array.from(l.name.trim()).length <= 16 && typeof l.url === "string" && /^https?:\/\//i.test(l.url.trim())) ? v.map((l) => ({ name: l.name.trim(), url: l.url.trim() })) : null;

  function handleFeed(m, myName) {
    const avatarOf = (author, fallback) => avatars[author] || fallback;
    const nameOf = (author, fallback) => profiles[author]?.name || fallback;
    const item = (row) => ({ id: row.id, at: row.at, text: row.body, author: { id: row.author === ME ? "me" : "#" + row.author.slice(-6),
      name: nameOf(row.author, row.author === ME ? myName : row.name), handle: row.handle, av: avatarOf(row.author, row.av) } });
    const postsBy = (author, before) => {
      const sel = feed.items.filter((r) => !r.parent && r.id < before && (!author || r.author === author)).sort((a, b) => b.id - a.id).slice(0, 21);
      return { more: sel.length > 20, posts: sel.slice(0, 20).map((r) => ({ ...item(r), kind: "user", flower: r.flower, flags: isOwner ? (feed.flags[r.id] || []).length : 0,
        liked: (feed.votes[r.id] || []).includes(ME), likes: (feed.votes[r.id] || []).length,
        replies: feed.items.filter((x) => x.parent === r.id).sort((a, b) => a.id - b.id).map(item) })) };
    };
    const before = Number(m.before) || Number.MAX_SAFE_INTEGER;
    const id = Number(m.id) || 0;
    if (m.op === "list") return postsBy(m.mine === true ? ME : "", before);
    if (m.op === "profile") {
      const row = m.of ? feed.items.find((r) => r.id === Number(m.of)) : null;
      if (m.of && !row) throw Error("这位玩家的动态已不存在");
      const author = row ? row.author : ME;
      const latest = feed.items.filter((r) => r.author === author).sort((a, b) => b.id - a.id)[0];
      const self = author === ME;
      return { profile: { author: { id: self ? "me" : "#" + author.slice(-6), name: nameOf(author, self ? myName : latest?.name || "路人"), handle: "", av: avatarOf(author, latest?.av || "") },
        charms: self ? perks.shown : PEOPLE[author]?.charms || [], links: profiles[author]?.links || PEOPLE[author]?.links || [] }, ...postsBy(author, before) };
    }
    if (m.op === "save") {
      if (m.av !== undefined && !avatarOk(m.av)) throw Error("这个头像用不了，换一个试试");
      if (m.name !== undefined && !String(m.name).trim()) throw Error("昵称不能为空");
      const links = m.links === undefined ? undefined : cleanLinks(m.links);
      if (links === null) throw Error("友链需要名称和 http(s) 开头的地址，最多 8 条");
      if (m.av !== undefined) avatars[ME] = m.av;
      const cur = profiles[ME] || { name: "", links: [] };
      profiles[ME] = { name: m.name !== undefined ? Array.from(String(m.name).trim()).slice(0, 12).join("") : cur.name, links: links ?? cur.links };
      persist();
      return {};
    }
    if (m.op === "avatar") {
      if (!avatarOk(m.av)) throw Error("这个头像用不了，换一个试试");
      avatars[ME] = m.av;
      persist();
      return { av: m.av };
    }
    const target = id ? feed.items.find((r) => r.id === id && !r.parent) : null;
    if (m.op !== "post" && !target) throw Error("这条动态已不存在");
    if (m.op === "post" || m.op === "reply") {
      const text = String(m.text || "").trim();
      let flower = null;
      if (m.op === "post" && m.plant) {
        const p = STATE.plants.find((q) => q.id === m.plant);
        if (!p) throw Error("请选择花铺中已经开放的花");
        flower = { id: p.id, name: "小花", rare: 1, art: p.art, pot: p.pot, status: p.status, by: p.plantedBy, floor: Math.floor((172 - p.y) / 70) + 1 };
      }
      if (!text && !flower) throw Error("请写点内容");
      feed.items.push({ id: feed.next++, parent: m.op === "reply" ? id : 0, author: ME, name: myName, handle: "", av: avatarOk(m.av) ? m.av : avatars[ME] || "leaf", at: Date.now(), body: text, flower });
    } else if (m.op === "like") {
      const v = (feed.votes[id] ||= []);
      if (m.on === true && !v.includes(ME)) v.push(ME);
      if (m.on !== true) feed.votes[id] = v.filter((x) => x !== ME);
    } else if (m.op === "report") {
      const f = (feed.flags[id] ||= []);
      if (!f.includes(ME)) f.push(ME);
    } else if (m.op === "delete") {
      if (target.author !== ME && !isOwner) throw Error("只能删除自己的动态");
      feed.items = feed.items.filter((r) => r.id !== id && r.parent !== id);
    } else throw Error("未知操作");
    persist();
    return {};
  }

  // ---------- the socket ----------
  const PEERS = [
    { sid: "p1", name: "小葵", look: [1, 3, 1], x: 180, y: 172, charms: PEOPLE.u1aaaaaa0001.charms },
    { sid: "p2", name: "momo", look: [4, 5, 2], x: 210, y: 102, charms: PEOPLE.u2bbbbbb0002.charms },
    { sid: "p3", name: "夜猫子", look: [7, 6, 0], x: 240, y: 32, charms: [] },
  ];
  class FakeWS {
    constructor() {
      this.readyState = 0;
      this.name = "小园丁";
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 10);
    }
    emit(msg) { setTimeout(() => this.readyState === 1 && this.onmessage && this.onmessage({ data: JSON.stringify(msg) }), 5); }
    send(raw) {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type === "hello") {
        this.name = m.name || this.name;
        this.me = { sid: "me000001", name: this.name, look: m.look, x: 60, y: 172, handle: "", avatar: "", sprite: m.sprite || "", charms: perks.shown };
        this.emit({ type: "welcome", you: { ...this.me, owner: ME, synced: false, isOwner }, perks: perksView(), peers: PEERS, state: STATE });
      } else if (m.type === "feed") {
        try { this.emit({ type: "feed-result", req: m.req, ...handleFeed(m, this.name) }); }
        catch (e) { this.emit({ type: "feed-result", req: m.req, error: e.message }); }
      } else if (m.type === "buy") {
        const [what, key] = String(m.item || "").split(":");
        const wasOpen = perksView().greenhouse;
        let bought;
        if (what === "item") {
          const it = ITEMS.find((x) => x.key === key);
          if (!it) return this.emit({ type: "error", code: "item" });
          const qty = Number(m.qty);
          if (!Number.isInteger(qty) || qty < 1 || qty > it.buyMax) return this.emit({ type: "error", code: "qty" });
          if (typeof m.req !== "string" || !m.req) return this.emit({ type: "error", code: "req" });
          if (seenReqs.has(m.req)) return this.emit({ type: "perks", perks: perksView() });
          if ((perks.items[key] || 0) + qty > it.stackMax) return this.emit({ type: "error", code: "stack" });
          seenReqs.add(m.req);
          perks.items[key] = (perks.items[key] || 0) + qty;
          bought = { kind: "item", key, qty };
        } else if (what === "drink" && isDrink(key)) {
          const first = !perks.charms[key];
          perks.charms[key] = (perks.charms[key] || 0) + 1;
          if (first && perks.shown.length < SHOW_MAX) perks.shown.push(key);
          bought = { kind: "drink", key, first };
        } else if (what === "seeds" && SEASONS.includes(key)) {
          if (perks.seeds.includes(key)) return this.emit({ type: "error", code: "have" });
          perks.seeds.push(key);
          bought = { kind: "seeds", key };
        } else return this.emit({ type: "error", code: "item" });
        perks.purchases += 1;
        save("fs_proto_perks", perks);
        this.emit({ type: "perks", perks: perksView(), bought, greenhouseNow: !wasOpen && perksView().greenhouse });
      } else if (m.type === "charms" && Array.isArray(m.shown)) {
        perks.shown = m.shown.filter((k, i, a) => isDrink(k) && perks.charms[k] && a.indexOf(k) === i).slice(0, SHOW_MAX);
        save("fs_proto_perks", perks);
        this.emit({ type: "perks", perks: perksView() });
      } else if (m.type === "config" && m.config && typeof m.config === "object") {
        // the owner's settings (?owner=1); the house works like cleanHouse() and the floor swap in src/index.ts
        if (!isOwner) return this.emit({ type: "error", code: "owner" });
        const h = m.config.house || {};
        const before = STATE.config.house;
        const on = h.greenhouse === true || Number(h.greenhouse) > 0;
        const floors = Math.min(on ? 11 : 12, Math.max(on ? 1 : 2, Math.round(Number(h.floors) || before.floors)));
        const width = Math.min(480, Math.max(200, Math.round((Number(h.width) || before.width) / 10) * 10));
        const a = before.floors, b = floors, d = (b - a) * 70;
        if (a !== b) for (const p of STATE.plants) {
          const k = Math.floor((172 - p.y) / 70);
          if (k === a) p.y -= d; else if (k === b) p.y += d;
        }
        const stories = floors + (on ? 1 : 0);
        // window style per floor; the two swapped floors keep their own
        const windows = {};
        for (const [k, v] of Object.entries(h.windows || {})) if (v === "full" && Number(k) >= 1 && Number(k) <= 12) windows[Number(k)] = "full";
        if (a !== b) { const wa = windows[a + 1], wb = windows[b + 1]; delete windows[a + 1]; delete windows[b + 1]; if (wb) windows[a + 1] = wb; if (wa) windows[b + 1] = wa; }
        STATE.config = { ...STATE.config, ...m.config, house: { floors, stories, width, greenhouse: on ? stories : 0, windows } };
        this.emit({ type: "state", state: STATE });
      } else if (m.type === "relocate") {
        // moving something (the real server also checks the spot: spotAllowed in src/index.ts; the page already
        // only offers spots that pass the same rule)
        const p = STATE.plants.find((q) => q.id === m.id);
        if (!p) return this.emit({ type: "error", code: "gone" });
        if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return this.emit({ type: "error", code: "spot" });
        p.x = Math.round(m.x); p.y = Math.round(m.y);
        this.emit({ type: "state", state: STATE, event: { kind: "relocate", actor: "me000001", id: p.id } });
      } else if (m.type === "jelly") {
        // jellyfish in tanks, with the rules of src/jellies.ts; kept in fs_proto_jellies
        const tanks = STATE.plants.filter((p) => p.deco === "tank");
        const room = (t) => STATE.jellies.filter((j) => j.tank === t.id).length < (STATE.tanks[t.id] || 4);
        const fail = (code) => this.emit({ type: "error", code });
        if (m.op === "adopt") {
          const t = tanks.find((x) => x.id === Number(m.tank));
          if (!t) return fail("tank");
          if (!room(t)) return fail("tank-full");
          const tpl = (window.__MOCK_JELLY_PRESETS__ || []).find((x) => x.art === m.art);
          const name = String(m.name || "").trim() || (tpl ? tpl.name : "手绘水母");
          STATE.jellies.push({ id: Math.max(0, ...STATE.jellies.map((j) => j.id)) + 1, tank: t.id, name: Array.from(name).slice(0, 12).join(""),
            species: tpl ? tpl.key : "custom", art: String(m.art), adopter: this.name, handle: "", keeper: ME.slice(-6),
            adoptedAt: Date.now(), status: "calm", mood: 80, fullness: 80 });
          STATE.ledger = [{ kind: "adopt", actor: this.name, target: name, at: Date.now() }, ...STATE.ledger];
        } else if (m.op === "feed") {
          // anyone feeds any jellyfish with their own food (in the prototype mood and fullness don't drop over time)
          const j = STATE.jellies.find((x) => x.id === Number(m.id));
          if (!j) return fail("gone");
          if (typeof m.req !== "string" || !m.req) return fail("req");
          if (seenReqs.has(m.req)) return this.emit({ type: "perks", perks: perksView() });
          if (j.fullness >= 90) return fail("not-hungry");
          if (!(perks.items["jelly-food"] > 0)) return fail("no-food");
          seenReqs.add(m.req);
          perks.items["jelly-food"] -= 1;
          save("fs_proto_perks", perks);
          j.fullness = Math.min(100, j.fullness + 35);
          j.mood = Math.min(100, j.mood + 10);
          j.fedBy = this.name;
          j.fedAt = Date.now();
          this.emit({ type: "perks", perks: perksView() });
        } else {
          const j = STATE.jellies.find((x) => x.id === Number(m.id));
          if (!j) return fail("gone");
          if (j.keeper ? j.keeper !== ME.slice(-6) : !isOwner) return fail("owner");
          if (m.op === "rename") {
            const name = String(m.name || "").trim();
            if (!name) return fail("name");
            j.name = Array.from(name).slice(0, 12).join("");
          } else if (m.op === "move") {
            const t = tanks.find((x) => x.id === Number(m.tank));
            if (!t) return fail("tank");
            if (t.id === j.tank) return fail("same-tank");
            if (!room(t)) return fail("tank-full");
            j.tank = t.id;
          } else if (m.op === "release") {
            if (typeof m.req !== "string" || !m.req) return fail("req");
            STATE.jellies = STATE.jellies.filter((x) => x !== j);
            STATE.ledger = [{ kind: "release", actor: this.name, target: j.name, at: Date.now() }, ...STATE.ledger];
          } else return fail("op");
        }
        save("fs_proto_jellies", STATE.jellies);
        this.emit({ type: "state", state: STATE, event: { kind: "jelly", op: m.op, id: Number(m.id) || 0, actor: this.me && this.me.sid } });
      } else if (m.type === "profile") {
        this.name = typeof m.name === "string" && m.name ? m.name : this.name;
      }
      // planting, moving and the rest are not kept in the prototype
    }
    close() { this.readyState = 3; }
  }
  window.WebSocket = FakeWS;
})();
