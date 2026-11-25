// 花铺 counter perks — PROTOTYPE, mock only. Drinks you buy at the counter (each one gives a
// keepsake charm for your Flower Feed profile), seed packs for the other seasons, and who may
// use the greenhouse. Everything is kept in this browser's localStorage; nothing is charged.
// The real shop should keep the same shapes per `owner` in the Durable Object and enforce them
// on the server (see the notes at the bottom of this file).
(() => {
  "use strict";

  // ---------- the menu ----------
  // price is in 花币 (shop coins) for when payment exists; for now every purchase is free.
  const CATS = [
    { key: "coffee", name: "咖啡" },
    { key: "milk", name: "牛奶" },
    { key: "tea", name: "茶饮" },
  ];
  // Charm art: 12 wide, one PX palette letter per pixel; rows 0-2 are the little key ring.
  const RING = ["....kkkk....", "...k....k...", "....kkkk...."];
  const DRINKS = [
    { key: "americano", cat: "coffee", name: "美式咖啡", desc: "苦一点，醒得快", price: 12, art: [
      "..kkkkkkkk..",
      ".ksssssssSk.",
      ".kkkkkkkkkk.",
      "..kwmmmmmk..",
      "..kwmmmmmk..",
      "..knnnnnNk..",
      "..knyynnNk..",
      "..knnnnnNk..",
      "...kwmmmk...",
      "...kwmmmk...",
      "...kkkkkk...",
    ] },
    { key: "latte", cat: "coffee", name: "焦糖拿铁", desc: "三层分明，奶泡厚厚的", price: 16, art: [
      "..kkkkkkkk..",
      "..kwmmmmmk..",
      "..kcmmmmmk..",
      "..kcooooOk..",
      "..kcooooOk..",
      "..kcnnnnNk..",
      "..kcnnnnNk..",
      "..kcnnnnNk..",
      "..kkkkkkkk..",
    ] },
    { key: "cappuccino", cat: "coffee", name: "卡布奇诺", desc: "奶泡上撒了可可粉", price: 15, art: [
      "...kkkkk....",
      "..kwwmmmk...",
      ".kmmmnmmmk..",
      ".kkkkkkkkk..",
      ".kwwwwwwskk.",
      ".kwbwbwwsk.k",
      ".kwwwwwwskk.",
      "..kwwwwsk...",
      "kkkkkkkkkkk.",
      "kssssssssSk.",
      ".kkkkkkkkk..",
    ] },
    { key: "strawberry", cat: "milk", name: "草莓牛奶", desc: "粉粉的，甜甜的", price: 10, art: [
      "...kkkkkk...",
      "...kwwwmk...",
      "..kwwwwmmk..",
      "..kkkkkkkk..",
      "..kpppppPk..",
      "..kppggpPk..",
      "..kpprrpPk..",
      "..kppRrpPk..",
      "..kpppppPk..",
      "..kkkkkkkk..",
    ] },
    { key: "banana", cat: "milk", name: "香蕉牛奶", desc: "圆滚滚的小罐子", price: 10, art: [
      "....kbbk....",
      "...kkkkkk...",
      "..kyyyyyyk..",
      ".kyyyyyyyyk.",
      ".kywwwwwyYk.",
      ".kywyywwyYk.",
      ".kywwwwwyYk.",
      ".kyyyyyyyYk.",
      "..kyyyyyYk..",
      "...kkkkkk...",
    ] },
    { key: "cocoa", cat: "milk", name: "棉花糖可可", desc: "热乎乎，飘着两颗棉花糖", price: 14, art: [
      ".kkkkkkkk...",
      ".kwwkkwwk...",
      ".kkkkkkkkk..",
      ".kNNNNNNNk..",
      ".krrrrrrRkk.",
      ".krwrrrrRk.k",
      ".krrrrrrRk.k",
      ".krrrrrrRkk.",
      "..kRRRRRk...",
      "..kkkkkkk...",
    ] },
    { key: "matcha", cat: "tea", name: "抹茶拿铁", desc: "牛奶在抹茶里打转", price: 16, art: [
      "..kkkkkkkk..",
      "..kcwmmmmk..",
      "..kclmlllk..",
      "..kcllmllk..",
      "..kcgllglk..",
      "..kcgggggk..",
      "..kcgggGGk..",
      "...kgggGk...",
      "...kkkkkk...",
    ] },
    { key: "osmanthus", cat: "tea", name: "桂花乌龙", desc: "秋天的味道，漂着小桂花", price: 14, art: [
      "..kkkkkkkk..",
      "..kcccccck..",
      "..kcyYyYyk..",
      "..kcYYYYYk..",
      "..kcYyYYYk..",
      "..kcYYYYYk..",
      "..kcYYYYOk..",
      "...kYYYOk...",
      "...kkkkkk...",
    ] },
  ];
  for (const d of DRINKS) d.rows = [...RING, ...d.art];
  const SEED_PRICE = 20;
  const SEASONS = ["spring", "summer", "autumn", "winter"];
  const SHOW_MAX = 5; // charms on a profile at once

  // ---------- what this browser has bought ----------
  const KEY = "fs_perks";
  const blank = () => ({ charms: {}, shown: [], seeds: {}, spent: 0, grants: [] });
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!v || typeof v !== "object") return blank();
      return { ...blank(), ...v };
    } catch { return blank(); }
  }
  let st = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const subs = new Set();
  const changed = () => { save(); subs.forEach((f) => { try { f(); } catch {} }); };

  let me = { owner: "", isOwner: false };
  const greenhouseOpen = () => !!(me.isOwner || st.spent > 0 || (me.owner && st.grants.includes(me.owner)));

  // one purchase; returns what changed so the UI can celebrate it
  function spend(price) {
    const wasOpen = greenhouseOpen();
    st.spent += 1; // counts purchases, not coins: any purchase opens the greenhouse
    void price;
    return { greenhouseNow: !wasOpen && greenhouseOpen() };
  }

  window.Perks = {
    CATS, DRINKS, SEASONS, SEED_PRICE, SHOW_MAX,
    drink: (key) => DRINKS.find((d) => d.key === key),
    setMe(owner, isOwner) { me = { owner: owner || "", isOwner: !!isOwner }; changed(); },
    onChange(f) { subs.add(f); return () => subs.delete(f); },

    buyDrink(key) {
      const d = this.drink(key);
      if (!d) return null;
      const r = spend(d.price);
      const first = !st.charms[key];
      st.charms[key] = (st.charms[key] || 0) + 1;
      // a new charm goes up on the profile straight away while there's room
      if (first && st.shown.length < SHOW_MAX) st.shown.push(key);
      changed();
      return { ...r, first, drink: d };
    },
    buySeeds(season) {
      if (!SEASONS.includes(season) || st.seeds[season]) return null;
      const r = spend(SEED_PRICE);
      st.seeds[season] = true;
      changed();
      return r;
    },
    hasSeeds: (season) => !!st.seeds[season],
    greenhouseOpen,
    // the current season's flowers are free for everyone; the others need the greenhouse and their seeds
    canPlant: (season, now) => !season || season === now || (greenhouseOpen() && !!st.seeds[season]),

    charms: () => DRINKS.filter((d) => st.charms[d.key]).map((d) => ({ ...d, count: st.charms[d.key] })),
    shown: () => st.shown.filter((k) => st.charms[k]),
    setShown(keys) { st.shown = keys.filter((k) => st.charms[k]).slice(0, SHOW_MAX); changed(); },

    // the owner hands out greenhouse access by visitor id
    granted: (owner) => st.grants.includes(owner),
    grant(owner, on) {
      st.grants = st.grants.filter((o) => o !== owner);
      if (on) st.grants.push(owner);
      changed();
    },
  };
})();

// Notes for the real version (server side, FlowerShopDO):
//   perks(owner TEXT PRIMARY KEY, spent INTEGER, seeds TEXT, charms TEXT, shown TEXT, greenhouse_grant INTEGER)
//   - `buy` over the WebSocket: { item: "drink:<key>" | "seeds:<season>" } -> updates the row, replies with the new perks.
//   - plant / relocate: an out-of-season flower needs (spent > 0 || greenhouse_grant || isOwner) AND seeds[season];
//     anything planted on the greenhouse floor needs the greenhouse to be open for that owner.
//   - the owner panel sets greenhouse_grant for a visitor; profile charms are read with the feed author.
