(() => {
  "use strict";

  // ---------- constants ----------
  let W = 320; // house width, set by the owner (config.house.width)
  let H = 184;
  let yOff = 0; // screenY = y + yOff; 1F ground is always GY = 172 (screenY = H - 12)
  let topStory = 1; // 0 = 1F, 1 = 2F, 2 = 3F, ...
  const GY = 172; // 1F ground line
  const ART_W = 11;
  const ART_H = 15;
  const ART_LEN = ART_W * ART_H;
  const INK = "#26221e";
  const RED = "#e60012";
  const WALL_COL = "#fbf7f0";
  // Pots go anywhere on the walls or floors of the multi-story shop.
  // Keep this block identical to the one in src/index.ts. setHouse() moves the right wall and the roof.
  const WALL = { x0: 25, x1: 295 };
  const FLOOR_Y = 172;
  const STORY_H = 70;
  let MAX_STORIES = 8;
  const STAIR_X = 123;
  const POT_W = 12;
  const POT_H = 29;
  const CEIL = 66; // a story's ceiling, above its floor

  // The shop's built-in pieces are furniture like any other (FIXTURES in src/templates.ts):
  // the owner can move, remove and add them. Each is drawn by FIXTURE_ART further down.
  const FIXTURES = {
    counter: { w: 78, h: 50, mount: "floor" },
    window: { w: 67, h: 29, below: 3, mount: "wall" },
    tank: { w: 15, h: 14, mount: "sill" },
    board: { w: 16, h: 20, mount: "wall" },
    clock: { w: 13, h: 13, mount: "wall" },
    poster: { w: 12, h: 15, mount: "wall" },
    pendant: { w: 11, h: 21, mount: "ceiling" },
    vine: { w: 10, h: 19, mount: "ceiling" },
  };
  const isFixture = (key) => typeof key === "string" && Object.hasOwn(FIXTURES, key);
  // each floor's window style, by floor number (1 = 1F): "classic" (default) or "full": every window on that
  // floor is a floor-length one, where it is installed (glassOf). Switching moves nothing. While the owner
  // panel is open, its choices preview.
  let ownerWins = null;
  const winStyleAt = (k) => {
    const preview = ownerWins && editor.dataset.for === "owner" && editor.classList.contains("open");
    const set = preview ? ownerWins : (shop.config && shop.config.house && shop.config.house.windows) || {};
    return set[k + 1] === "full" ? "full" : "classic";
  };
  const glassFloor = (k) => winStyleAt(k) === "full" && themeAt(k).key !== "green"; // the greenhouse is glass already
  const onGlassFloor = (p) => !!p && Number.isFinite(p.y) && glassFloor(storyOf(p.y));

  // Everything in the shop is a box standing on (x, y), the centre of its bottom edge.
  function sizeOf(p) {
    const key = p.deco || (p.kind === "furniture" && paintedFixtureKey(p.art));
    if (isFixture(key)) { const f = FIXTURES[key]; return { w: f.w, h: f.h, below: f.below || 0, mount: f.mount }; }
    const kind = p.kind || "flower";
    return { w: POT_W, h: POT_H, below: 0, mount: kind === "furniture" ? "floor" : kind };
  }
  function boxOf(p) {
    const s = sizeOf(p);
    const l = p.x - (s.w >> 1);
    return { l, r: l + s.w, t: p.y - s.h, b: p.y + s.below };
  }
  // ---- floor-length windows and the ladder: one layout, worked out alike here and in src/index.ts ----
  // On a floor whose windows are floor-length, each window there is one big pane (about 70% of the wall),
  // centred where the window is installed, from under the floor's plaque down to the floor; panes that would
  // touch are one pane. The ladder up from a floor stands at STAIR_X unless that floor's glass takes the wall
  // there; then it stands beside the glass, as close as it can. `full(k)`: story k has floor-length windows.
  const storyAt = (y) => Math.floor((FLOOR_Y - y) / STORY_H);
  // [x0, x1): the glass of window `win`, in a house `w` wide (the casing reaches 8 px further each side)
  function paneOf(win, w) {
    const pw = Math.round(((w - 84) * 196) / 236);
    const x0 = Math.round(Math.min(w - 27 - pw, Math.max(27, win.x - pw / 2)));
    return [x0, x0 + pw];
  }
  function panesOn(k, list, w, full) {
    if (!full(k)) return [];
    const spans = list.filter((o) => o.deco === "window" && storyAt(o.y) === k).map((o) => paneOf(o, w)).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const sp of spans) {
      const last = out[out.length - 1];
      if (last && sp[0] <= last[1] + 18) last[1] = Math.max(last[1], sp[1]);
      else out.push([...sp]);
    }
    return out;
  }
  // the x of the ladder from story k - 1 up to story k (its rails, newel post and trimmings: x - 12 .. x + 10)
  function ladderAt(k, list, w, full) {
    const panes = panesOn(k - 1, list, w, full);
    const free = (x) => x - 12 >= 20 && x + 10 <= w - 20 && panes.every(([a, b]) => x + 10 <= a - 9 || x - 12 >= b + 8);
    for (let dd = 0; dd < w; dd++) {
      if (free(STAIR_X - dd)) return STAIR_X - dd;
      if (free(STAIR_X + dd)) return STAIR_X + dd;
    }
    return STAIR_X;
  }
  // q in the way of window win's glass: something fixed to the wall in front of it, or another window whose
  // glass would run into it. Pots and tanks may go in front: they hang there in baskets (shelfUnder).
  function onGlass(q, win, w, full) {
    if (win.deco !== "window" || q.id === win.id) return false;
    const k = storyAt(win.y);
    if (!full(k) || storyAt(q.y) !== k) return false;
    const [x0, x1] = paneOf(win, w);
    if (q.deco === "window") { const [a, b] = paneOf(q, w); return a < x1 + 18 && x0 < b + 18; }
    if (sizeOf(q).mount !== "wall") return false;
    const a = boxOf(q);
    return a.l < x1 + 8 && a.r > x0 - 8 && a.b > FLOOR_Y - k * STORY_H - 53;
  }
  // a window whose box isn't drawn (its floor shows floor-length glass) only takes the wall from wall things
  const looseFrom = (win, q, full) => win.deco === "window" && full(storyAt(win.y)) && sizeOf(q).mount !== "wall";
  // a pot or a tank standing on a window's sill
  function onSill(p, win) {
    const m = sizeOf(p).mount;
    if (win.deco !== "window" || (m !== "flower" && m !== "sill") || p.y !== win.y) return false;
    const a = boxOf(p);
    const w = boxOf(win);
    return a.l >= w.l + 2 && a.r <= w.r - 2;
  }

  // a tank on the wall in front of floor-length glass (it hangs in a basket)
  function overPane(p, list, w, full) {
    const b = boxOf(p);
    return panesOn(storyAt(p.y), list, w, full).some(([x0, x1]) => b.l < x1 && b.r > x0);
  }
  // the ladders keep their column: the one in this room, up to the next floor, and the hole in this floor
  // where the one from below comes up (only things low on the wall stand in its way). A floor-length window
  // needn't keep clear: the ladder steps aside for it.
  function clearOfLadders(p, others, w, top, full) {
    const { mount } = sizeOf(p);
    const k = storyAt(p.y);
    if (mount === "ceiling" || (p.deco === "window" && full(k))) return true;
    const b = boxOf(p), list = others.filter((o) => o.id !== p.id);
    for (const s of [k + 1, k]) {
      if (s < 1 || s > top || (s === k && b.b <= FLOOR_Y - k * STORY_H - 10)) continue;
      const x = ladderAt(s, list, w, full);
      if (b.r > x - 8 && b.l < x + 8) return false;
    }
    return true;
  }

  // Keep in step with spotAllowed() in src/index.ts (this one also stays below the visible roof).
  function spotAllowed(p, others) {
    const b = boxOf(p);
    const { h, mount } = sizeOf(p);
    if (b.l < 19 || b.r > W - 19 || p.y > FLOOR_Y) return false;
    const k = Math.floor((FLOOR_Y - p.y) / STORY_H);
    if (k < 0 || k > topStory || k >= MAX_STORIES) return false;
    if (b.t < 31 - yOff) return false; // below the roof
    const d = FLOOR_Y - k * STORY_H - p.y;
    const sill = others.some((o) => o.id !== p.id && onSill(p, o));
    const wall = d >= 7 && d <= 44;
    const fits =
      mount === "floor" ? d === 0
      : mount === "sill" ? d === 0 || sill || (wall && overPane(p, others, W, glassFloor))
      : mount === "wall" ? d >= 2 && d + h <= CEIL
      : mount === "ceiling" ? d + h === CEIL
      : mount === "jelly" ? wall
      : d === 0 || sill || wall;
    if (!fits) return false;
    if (!clearOfLadders(p, others, W, topStory, glassFloor)) return false;
    if (p.kind === "flower" && !seasonOk(p.season, p.y)) return false;
    // in front of floor-length glass nothing new is fixed to the wall, and windows' glass doesn't run together.
    // Things already there stay and hang from the window's head on cords (overGlass); pots and tanks hang
    // there in baskets; things on the floor stand in front of it.
    if (others.some((o) => onGlass(p, o, W, glassFloor) || onGlass(o, p, W, glassFloor))) return false;
    return !others.some((o) => {
      if (o.id === p.id || onSill(p, o) || onSill(o, p) || looseFrom(o, p, glassFloor) || looseFrom(p, o, glassFloor)) return false;
      const c = boxOf(o);
      return b.l < c.r && c.l < b.r && b.t < c.b && c.t < b.b;
    });
  }

  // ---------- seasons: in-season flowers grow anywhere, the rest only in the greenhouse ----------
  // Calendar seasons follow this browser's local month; server checks use its timezone offset.
  const SEASONS = ["spring", "summer", "autumn", "winter"];
  const SEASON_NAMES = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
  function seasonAt(ms) {
    const m = new Date(ms).getMonth();
    return m >= 2 && m <= 4 ? "spring" : m >= 5 && m <= 7 ? "summer" : m >= 8 && m <= 10 ? "autumn" : "winter";
  }
  const nowSeason = () => seasonAt(Date.now());
  // the greenhouse floor (1 = 1F), 0 for none: always the top floor, above the owner's ordinary floors
  // (house.floors); the server keeps it there (cleanHouse in src/index.ts)
  function greenhouseFloor() {
    const h = shop.config && shop.config.house;
    return h && Number.isInteger(h.greenhouse) ? h.greenhouse : MAX_STORIES;
  }
  function seasonOk(season, y) {
    return !season || season === nowSeason() || Math.floor((FLOOR_Y - y) / STORY_H) + 1 === greenhouseFloor();
  }

  function storyOf(y) {
    return Math.max(0, Math.min(topStory, Math.floor((FLOOR_Y - y) / STORY_H)));
  }

  function floorOf(y) {
    return FLOOR_Y - storyOf(y) * STORY_H;
  }
  const FLOOR_X0 = 24;
  let FLOOR_X1 = 298;

  // the owner's house size: the right wall sits at W - 18, the roof spans 10 .. W - 10
  function setHouse(h) {
    const stories = h && Number.isInteger(h.stories) ? h.stories : 8;
    const width = h && Number.isInteger(h.width) ? h.width : 320;
    if (stories === MAX_STORIES && width === W) return false;
    MAX_STORIES = stories;
    W = width;
    WALL.x1 = W - 25;
    FLOOR_X1 = W - 22;
    const root = document.documentElement.style;
    root.setProperty("--scene-w", String(W));
    root.setProperty("--scene-h", String(12 + MAX_STORIES * STORY_H + 32));
    return true;
  }

  // items outside a shrunken house stay saved but out of sight
  function inHouse(p) {
    return boxOf(p).r <= W - 19 && Math.floor((FLOOR_Y - p.y) / STORY_H) < MAX_STORIES;
  }
  const WALK_SPEED = 0.11; // scene px per ms

  // palette index -> colour (index 0 is transparent)
  const PAL = [null, INK, "#ffffff", RED, "#ff8fab", "#f4b41a", "#f77f00", "#9b5de5",
    "#4ea8de", "#4b8b3b", "#68b054", "#2e5e2a", "#6b4423", "#ffd166", "#c9c3b8", "#a82035"];
  const PALETTE_HEX_LEN = 15 * 6;
  function validDrawing(s, pixels) {
    return typeof s === "string" && (s.length === pixels || s.length === pixels + PALETTE_HEX_LEN) && /^[0-9a-f]+$/.test(s);
  }
  function drawingPalette(s, pixels, fallback) {
    if (!validDrawing(s, pixels) || s.length === pixels) return fallback.slice();
    return [null, ...Array.from({ length: 15 }, (_, i) => "#" + s.slice(pixels + i * 6, pixels + (i + 1) * 6))];
  }
  function encodeDrawing(pixels, palette, fallback) {
    const art = pixels.join("");
    return palette.every((c, i) => c === fallback[i]) ? art : art + palette.slice(1).map((c) => c.slice(1).toLowerCase()).join("");
  }
  const POTS = [
    { rim: "#dc784b", body: "#c8643c", hi: "#eb946b" },
    { rim: "#ffffff", body: "#f1efea", hi: "#ffffff", band: "#4ea8de" },
    { rim: "#4a4540", body: "#35302b", hi: "#5b554e" },
    { rim: "#ffffff", body: RED, hi: "#ff5a5a" },
  ];
  const HAIR = ["#26221e", "#5c3a21", "#c8a27a", "#e8e2d4", "#9b5de5", "#e84a5f", "#4ea8de", "#3b3561"];
  const CLOTH = [RED, "#ffffff", "#4b8b3b", "#4ea8de", "#f4b41a", "#9b5de5", "#35302b", "#ff8fab"];
  const SKIN = "#ffe3cc";
  const EMOTES = ["(｡･ω･｡)", "o(｀ω´ )o", "(=^･ω･^=)", "(っ´ω`c)", "♪(´ε` )", "ヾ(•ω•`)o", "(*/ω＼*)", "♡", "(*´▽`*)"];
  const GLOW = ["#e60012", "#ff8fab", "#f4b41a", "#f77f00", "#9b5de5", "#4ea8de", "#4b8b3b", "#68b054",
    "#fb6f92", "#43c6ac", "#ffb703", "#c77dff", "#ff5d8f", "#2b7bba", "#e84a5f", "#06d6a0"];

  const $ = (s) => document.querySelector(s);
  const shell = $("#shell");
  const cv = $("#scene");
  const g = cv.getContext("2d");
  const sky = $("#sky");
  const sg = sky.getContext("2d");
  const overlay = $("#overlay");
  const pop = $("#pop");
  const emotesEl = $("#emotes");
  const editor = $("#editor");
  const sillEl = $("#sill");

  // ---------- persistence ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const rand = (n) => Math.floor(Math.random() * n);
  let vid = store.get("fs_vid", null);
  if (!vid) {
    vid = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
    store.set("fs_vid", vid);
  }
  let myName = store.get("fs_name", "");
  let myLook = store.get("fs_look", null);
  if (!Array.isArray(myLook)) {
    myLook = [rand(8), rand(8), rand(4)];
    store.set("fs_look", myLook);
  }
  let sill = store.get("fs_sill", []);
  let lastArt = store.get("fs_art", null);

  // ---------- runtime state ----------
  let shop = { plants: [], ledger: [], stats: { seeds: 0, claimed: 0 } };
  let templates = [];
  let me = null; // { sid, owner }
  const avatars = new Map();
  let hover = null;
  let mode = null; // placement: { kind: "plant" | "move", art, pot, note?, id?, ghost }
  let popFor = null; // { kind: "plant", id } | { kind: "ledger" }
  const parts = [];
  const icons = [];
  let catAwakeUntil = 0;
  let donutBites = 0;
  let donutBackAt = 0;
  let jellyKick = 0;
  let lampOn = true;
  let ws = null;
  let lastPointerType = "mouse";
  // night mode follows the clock unless you pick day or night yourself
  let nightPref = store.get("fs_night", null); // true | false | null (follow the clock)
  // Local time with a seasonal daylight curve; the indoor night toggle leaves the window clock alone.
  const clockNight = () => {
    const d = new Date();
    const t = d.getHours() + d.getMinutes() / 60;
    const { rise, set } = sunTimes(d);
    return t < rise - 0.5 || t >= set + 0.5;
  };
  const isNight = () => (nightPref === null ? clockNight() : nightPref);
  let loginOn = false; // the server has an X app configured
  let xUser = null; // { handle, name, avatar } when signed in with X

  // X profile pictures, fetched through our own origin so the canvas can draw them
  const avatarCache = new Map();
  const avatarSrc = (url) => "/api/avatar?u=" + encodeURIComponent(url);
  function avatarPix(url) {
    let e = avatarCache.get(url);
    if (!e) {
      e = { pix: null };
      avatarCache.set(url, e);
      const img = new Image();
      img.onload = () => {
        // shrunk to 4 x 4 so it stays a small tag next to the pixel art
        const c = document.createElement("canvas");
        c.width = 4;
        c.height = 4;
        const ctx = c.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, 4, 4);
        e.pix = c;
      };
      img.src = avatarSrc(url);
    }
    return e.pix;
  }

  // the planter's face: under a wall shelf between its legs, or on the front of a pot standing on
  // a floor or sill. Furniture and jellyfish don't get one, so it never covers them.
  function drawBadge(p, y, url) {
    if ((p.kind || "flower") !== "flower") return;
    const pix = url && avatarPix(url);
    if (!pix) return;
    if (hasShelf({ ...p, y })) {
      R(g, p.x - 2, y + 3, 6, 5, INK);
      g.drawImage(pix, p.x - 1, y + 3);
      return;
    }
    R(g, p.x - 2, y - 6, 6, 6, INK);
    g.drawImage(pix, p.x - 1, y - 5);
  }

  // ---------- drawing helpers ----------
  function R(ctx, x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  // tiny pixel icons used inside panels instead of emoji
  const ICONS = {
    seed: [[2, 2, 1, 4, "#4b8b3b"], [0, 1, 2, 1, "#68b054"], [3, 0, 2, 1, "#68b054"], [3, 1, 1, 1, "#4b8b3b"]],
    drop: [[2, 0, 1, 1, "#4ea8de"], [1, 1, 3, 1, "#4ea8de"], [0, 2, 5, 2, "#4ea8de"], [1, 4, 3, 1, "#4ea8de"], [1, 2, 1, 1, "#90e0ef"]],
    flower: [[1, 0, 3, 1, "#ff8fab"], [0, 1, 5, 3, "#ff8fab"], [1, 4, 3, 1, "#ff8fab"], [2, 2, 1, 1, "#f4b41a"], [2, 5, 1, 1, "#4b8b3b"]],
    ok: [[0, 2, 1, 2, "#4b8b3b"], [1, 3, 1, 2, "#4b8b3b"], [2, 4, 1, 2, "#4b8b3b"], [3, 3, 1, 2, "#4b8b3b"], [4, 1, 1, 3, "#4b8b3b"], [5, 0, 1, 2, "#4b8b3b"]],
    no: [[0, 0, 2, 1, "#26221e"], [4, 0, 2, 1, "#26221e"], [1, 1, 2, 1, "#26221e"], [3, 1, 2, 1, "#26221e"], [2, 2, 2, 2, "#26221e"],
      [1, 4, 2, 1, "#26221e"], [3, 4, 2, 1, "#26221e"], [0, 5, 2, 1, "#26221e"], [4, 5, 2, 1, "#26221e"]],
  };
  const iconUrls = {};
  function ico(kind) {
    if (!iconUrls[kind]) {
      const c = document.createElement("canvas");
      c.width = 6;
      c.height = 6;
      const ctx = c.getContext("2d");
      for (const [x, y, w, h, col] of ICONS[kind]) R(ctx, x, y, w, h, col);
      iconUrls[kind] = c.toDataURL();
    }
    return `<img class="ico ico-${kind}" src="${iconUrls[kind]}" alt="" />`;
  }

  const domCache = new Map();
  function dominant(art) {
    if (paintedFixtureKey(art)) return RED;
    if (domCache.has(art)) return domCache.get(art);
    const counts = {};
    for (const ch of art.slice(0, ART_LEN)) {
      if (ch === "0" || ch === "9" || ch === "a" || ch === "b" || ch === "c" || ch === "1") continue;
      counts[ch] = (counts[ch] || 0) + 1;
    }
    let best = "3";
    let n = 0;
    for (const k in counts) if (counts[k] > n) { n = counts[k]; best = k; }
    const col = drawingPalette(art, ART_LEN, PAL)[parseInt(best, 16)];
    domCache.set(art, col);
    return col;
  }

  function drawPot(ctx, x, y, pot) {
    const P = POTS[pot] || POTS[0];
    R(ctx, x - 5, y - 7, 11, 2, INK);
    R(ctx, x - 4, y - 5, 9, 4, INK);
    R(ctx, x - 3, y - 1, 7, 1, INK);
    R(ctx, x - 4, y - 6, 9, 1, P.rim);
    R(ctx, x - 3, y - 4, 7, 3, P.body);
    R(ctx, x - 2, y - 4, 1, 3, P.hi);
    if (P.band) R(ctx, x - 3, y - 3, 7, 1, P.band);
    R(ctx, x - 4, y - 7, 9, 1, "#4a3525");
  }

  function drawArt(ctx, art, x, y, sway) {
    const palette = drawingPalette(art, ART_LEN, PAL);
    const left = x - 5;
    const top = y - 7 - ART_H;
    for (let r = 0; r < ART_H; r++) {
      const off = r < 8 ? sway : 0;
      for (let c = 0; c < ART_W; c++) {
        const ch = art.charCodeAt(r * ART_W + c);
        if (ch === 48) continue;
        const idx = ch <= 57 ? ch - 48 : ch - 87;
        R(ctx, left + c + off, top + r, 1, 1, palette[idx]);
      }
    }
  }

  function drawPlant(ctx, p, y, now, ghost) {
    const x = p.x;
    if (p.status === "bloom") {
      const sway = ghost ? 0 : Math.floor(now / 900 + p.id * 0.37) % 2;
      drawArt(ctx, p.art, x, y, sway);
    } else if (p.status === "sprout") {
      const col = dominant(p.art);
      const sway = Math.floor(now / 900 + p.id * 0.37) % 2;
      R(ctx, x, y - 13, 1, 6, "#4b8b3b");
      R(ctx, x - 2 + sway, y - 11, 2, 1, "#68b054");
      R(ctx, x - 3 + sway, y - 12, 2, 1, "#68b054");
      R(ctx, x + 1, y - 10, 2, 1, "#4b8b3b");
      R(ctx, x + 2, y - 11, 2, 1, "#68b054");
      R(ctx, x + sway - 1, y - 15, 3, 2, col);
    } else if (p.status === "seed") {
      const col = dominant(p.art);
      R(ctx, x - 2, y - 8, 5, 1, "#5c4028");
      R(ctx, x - 1, y - 9, 3, 1, "#7a5638");
      R(ctx, x + 3, y - 12, 1, 5, "#8d6e63");
      R(ctx, x + 2, y - 14, 3, 2, "#f5ebe0");
      R(ctx, x + 3, y - 13, 1, 1, col);
    }
    drawPot(ctx, x, y, p.pot);
  }

  function drawArtRows(ctx, art, left, top, offOf) {
    const palette = drawingPalette(art, ART_LEN, PAL);
    for (let r = 0; r < ART_H; r++) {
      const off = offOf(r);
      for (let c = 0; c < ART_W; c++) {
        const ch = art.charCodeAt(r * ART_W + c);
        if (ch === 48) continue;
        const idx = ch <= 57 ? ch - 48 : ch - 87;
        R(ctx, left + c + off, top + r, 1, 1, palette[idx]);
      }
    }
  }

  // anything a visitor added: flowers grow in pots, furniture stands on the floor,
  // jellyfish bob in the air and wave their tentacles
  function drawItem(ctx, p, y, now, ghost) {
    if (p.deco) return drawFixture(ctx, p, y, now);
    const kind = p.kind || "flower";
    if (kind === "flower") return drawPlant(ctx, p, y, now, ghost);
    const key = kind === "furniture" && paintedFixtureKey(p.art);
    if (key) {
      const sprite = paintedSprite(ghost && mode ? mode : p, key);
      ctx.drawImage(sprite, p.x - (sprite.width >> 1), y - FIXTURES[key].h);
      return;
    }
    if (kind === "furniture") return drawArtRows(ctx, p.art, p.x - 5, y - ART_H, () => 0);
    const t = now + (p.id || 0) * 777;
    const bob = ghost ? 0 : Math.round(Math.sin(t / 700) * 1.5);
    const ph = ghost ? 0 : Math.floor(t / 300) % 2;
    drawArtRows(ctx, p.art, p.x - 5, y - 4 - ART_H + bob, (r) => (r >= ART_H - 5 ? (r + ph) % 2 : 0));
  }

  function miniCanvas(art, pot, status = "bloom", kind = "flower") {
    const c = document.createElement("canvas");
    c.width = ART_W;
    c.height = ART_H + 7;
    const ctx = c.getContext("2d");
    drawItem(ctx, { x: 5, id: 0, art, pot, status, kind }, ART_H + 7, 0, true);
    return c;
  }

  // a built-in piece at 1:1, shown no bigger than maxW x maxH css px (pixel-doubled when it fits)
  function fixtureCanvas(deco, maxW = 66, maxH = 44) {
    const f = FIXTURES[deco];
    const c = document.createElement("canvas");
    c.width = f.w;
    c.height = f.h + (f.below || 0);
    drawFixture(c.getContext("2d"), { deco, x: f.w >> 1, id: 0 }, f.h, 0);
    return sizeFixtureCanvas(c, maxW, maxH);
  }
  function sizeFixtureCanvas(c, maxW = 66, maxH = 44) {
    const s = Math.min(2, maxW / c.width, maxH / c.height);
    c.style.width = Math.round(c.width * s) + "px";
    c.style.height = Math.round(c.height * s) + "px";
    return c;
  }
  // A painted copy keeps the fixture's native RGBA pixels, including partial transparency.
  // Unpainted fixtures keep their usual live drawing and interactions.
  function paintedFixtureKey(art) {
    if (typeof art !== "string") return null;
    const end = art.indexOf(":");
    if (end < 1) return null;
    const key = art.slice(0, end);
    return isFixture(key) ? key : null;
  }
  function decodeFixture(art, key) {
    const f = FIXTURES[key];
    const c = document.createElement("canvas");
    c.width = f.w;
    c.height = f.h + (f.below || 0);
    const bytes = atob(art.slice(key.length + 1));
    if (bytes.length !== 4 * c.width * c.height) throw new Error("Invalid fixture dimensions");
    const ctx = c.getContext("2d");
    const pixels = ctx.createImageData(c.width, c.height);
    for (let i = 0; i < bytes.length; i++) pixels.data[i] = bytes.charCodeAt(i);
    ctx.putImageData(pixels, 0, 0);
    return c;
  }
  function fixtureGeometry(grid, source) {
    const cell = Math.floor(Math.min(grid.width / source.width, grid.height / source.height));
    return { cell, left: (grid.width - cell * source.width) >> 1, top: grid.height - cell * source.height };
  }
  // Cache decoded scene sprites by item so removed items can be garbage-collected.
  const paintedSprites = new WeakMap();
  function paintedSprite(p, key) {
    let sprite = paintedSprites.get(p);
    if (!sprite || sprite.art !== p.art) {
      sprite = { art: p.art, canvas: decodeFixture(p.art, key) };
      paintedSprites.set(p, sprite);
    }
    return sprite.canvas;
  }
  function itemCanvas(p, maxW, maxH) {
    const key = paintedFixtureKey(p.art);
    if (key && p.kind === "furniture") {
      const canvas = decodeFixture(p.art, key);
      return sizeFixtureCanvas(canvas, maxW, maxH);
    }
    return isFixture(p.deco) ? fixtureCanvas(p.deco, maxW, maxH) : miniCanvas(p.art, p.pot, p.status, p.kind);
  }

  // ---------- sound ----------
  let audio = null;
  function tone(freqs, dur = 0.06, vol = 0.02) {
    try {
      if (!audio) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audio = new AC();
      }
      if (audio.state === "suspended") audio.resume();
      const t0 = audio.currentTime;
      freqs.forEach((f, i) => {
        const o = audio.createOscillator();
        const gn = audio.createGain();
        o.type = "square";
        o.frequency.setValueAtTime(f, t0 + i * dur);
        gn.gain.setValueAtTime(vol, t0 + i * dur);
        gn.gain.exponentialRampToValueAtTime(0.0005, t0 + (i + 1) * dur);
        o.connect(gn);
        gn.connect(audio.destination);
        o.start(t0 + i * dur);
        o.stop(t0 + (i + 1) * dur);
      });
    } catch {}
  }

  // ---------- the view from the windows: it follows the visitor's own clock and calendar ----------
  // sunrise and sunset in local hours, for a mid-northern latitude (about 35°N):
  // roughly 7:10 / 16:50 at midwinter and 4:50 / 19:10 at midsummer
  function sunTimes(d) {
    const day = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);
    const len = 12 + 2.3 * Math.cos(((day - 172) / 365) * Math.PI * 2);
    return { rise: 12 - len / 2, set: 12 + len / 2 };
  }

  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function mixHex(a, b, t) {
    const A = hexRgb(a);
    const B = hexRgb(b);
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }

  // the colours and lights in the sky at local time d; drawRoom() works it out once a frame
  function skyState(d) {
    const t = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    const { rise, set } = sunTimes(d);
    // [hour, top of the sky, horizon]
    const keys = [
      [rise - 1, "#141a36", "#24305a"],
      [rise - 0.4, "#2d3166", "#9a6b8f"],
      [rise, "#6f7fbf", "#f6b48f"],
      [rise + 1.2, "#8fcdf0", "#dcf0f9"],
      [set - 1.3, "#8fcdf0", "#dcf0f9"],
      [set - 0.4, "#a7c3e2", "#f7cf94"],
      [set, "#6f78b5", "#f39a6b"],
      [set + 0.6, "#2a2f62", "#6b4f7d"],
      [set + 1.2, "#141a36", "#24305a"],
    ];
    let top = keys[0][1];
    let bottom = keys[0][2];
    for (let i = 0; i + 1 < keys.length; i++) {
      const [t0, a0, b0] = keys[i];
      const [t1, a1, b1] = keys[i + 1];
      if (t >= t0 && t < t1) {
        top = mixHex(a0, a1, (t - t0) / (t1 - t0));
        bottom = mixHex(b0, b1, (t - t0) / (t1 - t0));
      }
    }
    // the sky in stepped bands, one per few pixels, so it stays pixel art
    const bands = [0, 1, 2, 3, 4, 5].map((i) => mixHex(top, bottom, i / 5));
    const sun = (t - rise) / (set - rise); // 0 at sunrise, 1 at sunset
    const dark = t < rise - 0.4 || t > set + 0.6 ? 1 : t < rise ? (rise - t) / 0.4 : t > set ? (t - set) / 0.6 : 0;
    const moon = ((t - set + 24) % 24) / (24 - (set - rise)); // 0 at sunset, 1 at sunrise
    const phase = (((d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % 29.530588) / 29.530588; // 0 new, 0.5 full
    const season = seasonAt(d.getTime());
    return { bands, sun, dark, moon, phase, season, hour: d.getHours() };
  }
  let skyNow = null; // set on the first frame

  // ---------- the sky outside: dotted cloud, one field shared by every window and the page ----------
  // Clouds are drawn like a printed halftone, dots on a fixed 2 px grid: where a cloud is thin its dots are
  // few, pale and break up at random; as it thickens they grow denser and deeper in colour, until its core
  // closes into nearly solid patches. Two layers: a large, slow, pale one far behind, and a nearer one with
  // the shapes and the depth. The cloud drifts; the dot grid stays on the scene's pixels. Each window looks
  // out from where it really is, so different floors see different parts of the same sky.
  const SKY_P = 576; // the field repeats every 576 px sideways, so it can drift forever
  const SKY_Y0 = -760; // the highest scene row any window can reach (12 storeys and the roof)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  function skyHash(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // smooth value noise, periodic sideways
  function skyNoise(x, y, cw, ch, seed) {
    const nx = SKY_P / cw;
    const gx = x / cw, gy = y / ch;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = ((x0 % nx) + nx) % nx, b = (a + 1) % nx;
    const v00 = skyHash(a, y0, seed), v10 = skyHash(b, y0, seed), v01 = skyHash(a, y0 + 1, seed), v11 = skyHash(b, y0 + 1, seed);
    return (v00 + (v10 - v00) * sx) * (1 - sy) + (v01 + (v11 - v01) * sx) * sy;
  }
  // [cell width, cell height, weight] per octave; widths divide SKY_P so every layer wraps
  const SKY_OCT = {
    mass: [[192, 80, 0.5], [96, 40, 0.25], [48, 20, 0.15], [24, 10, 0.1]],
    detail: [[48, 20, 0.55], [24, 10, 0.3], [12, 5, 0.15]],
    far: [[288, 120, 0.6], [144, 60, 0.28], [72, 30, 0.12]],
  };
  const SKY_SEED = { mass: 11, detail: 29, far: 53 };
  const skyRowCache = { mass: new Map(), detail: new Map(), far: new Map() };
  // one row of one layer, computed once and kept
  function skyRow(layer, y) {
    const cache = skyRowCache[layer];
    let row = cache.get(y);
    if (!row) {
      row = new Float32Array(SKY_P);
      const oct = SKY_OCT[layer];
      for (let x = 0; x < SKY_P; x++) {
        let v = 0;
        for (let i = 0; i < oct.length; i++) v += skyNoise(x, y, oct[i][0], oct[i][1], SKY_SEED[layer] + i) * oct[i][2];
        row[x] = v;
      }
      cache.set(y, row);
    }
    return row;
  }

  // palettes: [air, far dots, cloud dots light .. deep (4)], from the pale paper of day to the night's ink blue
  const SKY_PAL = {
    day: ["#f5f7fc", "#dfe6f6", "#c2cfee", "#97abe0", "#6d86cc", "#4f69b6"],
    dawn: ["#f8f1f0", "#e7dfeb", "#ccc5e4", "#a7a7d9", "#7f87c6", "#6169b0"],
    dusk: ["#f6e9e4", "#e6d6de", "#ccbad8", "#a99dcb", "#837ab9", "#665da3"],
    blue: ["#2b3263", "#353e72", "#46538a", "#5a6aa3", "#7487c0", "#93a6da"],
    night: ["#141a33", "#1d2545", "#2a365e", "#3a4a7c", "#5064a0", "#7189c8"],
  };
  // where the day is: between which two of night / blue / dawn / day / dusk, and how far (in 12 steps: few rebuilds)
  function skyPhase(d) {
    const t = d.getHours() + d.getMinutes() / 60;
    const { rise, set } = sunTimes(d);
    const keys = [
      [rise - 1.1, "night"], [rise - 0.4, "blue"], [rise + 0.1, "dawn"], [rise + 1.3, "day"],
      [set - 1.2, "day"], [set - 0.2, "dusk"], [set + 0.5, "blue"], [set + 1.2, "night"],
    ];
    if (t < keys[0][0] || t >= keys[keys.length - 1][0]) return ["night", "night", 0];
    for (let i = 0; i + 1 < keys.length; i++) {
      const [t0, a] = keys[i], [t1, b] = keys[i + 1];
      if (t >= t0 && t < t1) return [a, b, Math.round(((t - t0) / (t1 - t0)) * 12) / 12];
    }
    return ["day", "day", 0];
  }

  // the colours, sun and moon for one moment; worked out once per change, shared by every pixel
  let worldP = null;
  function worldParams(now) {
    const d = new Date();
    const [a, b, f] = skyPhase(d);
    const pal = SKY_PAL[a].map((c, j) => mixHex(c, SKY_PAL[b][j], f));
    const s = skyNow || (skyNow = skyState(d));
    const day = s.sun > -0.04 && s.sun < 1.04;
    const body = skyBodyAt(day ? Math.min(1, Math.max(0, s.sun)) : s.moon);
    const offM = Math.floor(now / 6000), offF = Math.floor(now / 16000);
    const key = [offM, offF, pal.join(""), s.dark > 0.5, day, body.x, body.y, Math.round(s.phase * 16)].join("|");
    if (worldP && worldP.key === key) return worldP;
    // the sun (a warm disc in a dithered halo) or tonight's moon, as a 13 x 13 stamp, seen only in clear air
    const stamp = new Array(169).fill(null);
    const dot = (i, j, col) => { if (Math.abs(i) <= 6 && Math.abs(j) <= 6) stamp[(j + 6) * 13 + i + 6] = hexRgb(col); };
    if (day) {
      const fs = Math.min(1, Math.max(0, s.sun));
      const col = mixHex("#f4c27e", "#f0946a", (1 - Math.sin(Math.PI * fs)) ** 2);
      const halo = mixHex(col, pal[0], 0.55);
      for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
        const d2 = i * i + j * j;
        if (d2 <= 36 && d2 > 9 && !(i & 1) && !(j & 1) && BAYER[((j & 3) << 2) | (i & 3)] < (1 - d2 / 36) * 1.6) dot(i, j, halo);
        if ((Math.abs(i) <= 1 && Math.abs(j) <= 2) || (Math.abs(i) <= 2 && Math.abs(j) <= 1)) dot(i, j, col);
      }
    } else {
      const k = Math.cos(s.phase * Math.PI * 2);
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const d2 = i * i + j * j;
        if (d2 <= 25 && d2 > 9 && !(i & 1) && !(j & 1)) dot(i, j, pal[2]);
      }
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
        if ((j === 0 || j === 4) && (i === 0 || i === 4)) continue;
        const u = (i - 2) / 2.5;
        const w = Math.sqrt(Math.max(0, 1 - ((j - 2) / 2.5) ** 2));
        dot(i - 2, j - 2, (s.phase < 0.5 ? u > k * w : u < -k * w) ? "#f3ecd0" : pal[2]);
      }
    }
    worldP = {
      key, dark: s.dark, rgb: pal.map(hexRgb), offM, offF, stamp, bx: body.x - 6, by: body.y - 6,
      star: hexRgb("#e9e2c4"), star2: hexRgb(mixHex(pal[0], "#e9e2c4", 0.45)),
    };
    return worldP;
  }

  // the colour of scene pixel (x, y) outside
  function worldRGB(x, y, P) {
    const r = Math.max(SKY_Y0, y);
    const xi = ((x % SKY_P) + SKY_P) % SKY_P;
    const grid = !(x & 1) && !(y & 1); // the halftone grid
    const half = !((x + y) & 1); // and the dots between, for the thicker parts
    const h = skyHash(xi, r, 3);
    // the near cloud: big masses, roughened by smaller detail
    const m = skyRow("mass", r)[(xi + P.offM) % SKY_P];
    const dt = skyRow("detail", r + 300)[(xi + P.offM) % SKY_P];
    const c = (m + (dt - 0.5) * 0.4 - 0.5) * 3.2; // < 0 clear air, 0 .. 1 thin to thick
    if (c > 0) {
      // thin white veins wind through the body, so it reads as folds and layers, not a blot
      const vein = Math.abs(skyRow("detail", r + 900)[(xi + P.offM) % SKY_P] - 0.5);
      if (c > 0.18 && c < 0.85 && vein < 0.018) return P.rgb[0];
      // density in clean bands: a thin rim of breaking dots, then the grid, then the grid filled in
      if (c < 0.1) { if (grid && h < c / 0.1) return P.rgb[2]; }
      else if (c < 0.38) { if (grid) return P.rgb[2]; }
      else if (c < 0.62) { if (grid) return P.rgb[3]; if (half) return P.rgb[2]; }
      else if (c < 0.84) { if (grid) return P.rgb[4]; return P.rgb[half ? 3 : 2]; }
      else return P.rgb[grid ? 5 : half ? 4 : 3];
    }
    // clear air: the sun or moon, a pale far cloud behind, a few stars at night
    const bi = x - P.bx, bj = y - P.by;
    if (bi >= 0 && bi < 13 && bj >= 0 && bj < 13 && P.stamp[bj * 13 + bi]) return P.stamp[bj * 13 + bi];
    const f = skyRow("far", r + 600)[(xi + P.offF) % SKY_P];
    if (grid && f > 0.54 && h < (f - 0.54) * 4) return P.rgb[1];
    if (P.dark > 0.5 && skyHash(xi + P.offF, r, 7) < 0.004) return (x + y) & 1 ? P.star : P.star2;
    return P.rgb[0];
  }

  // The sky is seen only through the shop's glass: the classic windows, the door's little window, the
  // floor-length windows and the greenhouse panes. It is coloured into a buffer the size of the scene, a
  // slice of rows per frame, and swapped in when done, so a change of light never stalls a frame; each
  // frame it is laid behind the room (destination-over), clipped to those openings, after the night shade.
  let wBuf = null;
  let wShown = null; // the region in the buffer
  let wJob = null;
  let wDone = "";
  function skyOpenings() {
    const out = [...windowHoles(), ...glassRects()];
    const gk = greenhouseFloor() - 1;
    if (gk >= 0 && gk <= topStory) { const { fy, top, l, r } = roomOf(gk); out.push([l, top, r - l, fy - top - 4]); }
    return out;
  }
  function drawWorld(now) {
    const y0 = Math.max(SKY_Y0, -yOff);
    const region = { x0: 0, y0, w: W, h: GY - y0 };
    const rk = [y0, W].join(",");
    const P = worldParams(now);
    const key = rk + "|" + P.key;
    if ((!wJob && key !== wDone) || (wJob && wJob.rk !== rk)) {
      wJob = { rk, key, region, P, img: new ImageData(region.w, region.h), row: 0 };
    }
    if (wJob) {
      const { region: R0, P: PJ, img } = wJob;
      let budget = wBuf ? 24000 : Infinity;
      while (wJob.row < R0.h && budget > 0) {
        const y = R0.y0 + wJob.row;
        let o = wJob.row * R0.w * 4;
        for (let x = R0.x0; x < R0.x0 + R0.w; x++, o += 4) {
          const c = worldRGB(x, y, PJ);
          img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
        }
        wJob.row++;
        budget -= R0.w;
      }
      if (wJob.row >= R0.h) {
        wBuf = wBuf || document.createElement("canvas");
        wBuf.width = R0.w; wBuf.height = R0.h;
        wBuf.getContext("2d").putImageData(img, 0, 0);
        wShown = R0;
        wDone = wJob.key;
        wJob = null;
      }
    }
    if (!wShown) return;
    g.save();
    g.beginPath();
    for (const [x, y, w, h] of skyOpenings()) g.rect(x, y, w, h);
    g.clip();
    g.globalCompositeOperation = "destination-over";
    // the season in the air (drawn first, so it lies in front of the sky): snow, petals, leaves, fireflies
    const { season, dark } = skyNow || {};
    const { x0: X, y0: Y, w, h } = wShown;
    if (season === "winter") {
      g.fillStyle = "#ffffff";
      for (let i = 0, n = Math.round((w * h) / 700); i < n; i++) {
        g.fillRect(X + Math.floor((i * 17 + now / 220 * (1 + (i % 3) * 0.4)) % w), Y + Math.floor((now / (70 + (i % 4) * 25) + i * 23) % h), 1, 1);
      }
    } else if (season === "spring" || season === "autumn") {
      const cols = (season === "spring" ? ["#f6d8e0", "#eec6d2"] : ["#ecdccd", "#e2d0c2"]).map((col) => mixHex(col, "#3a4470", dark * 0.75));
      for (let i = 0, n = Math.round((w * h) / 2600); i < n; i++) {
        g.fillStyle = cols[i % 2];
        g.fillRect(X + Math.floor((i * 23 + now / 260) % w), Y + Math.floor((now / (110 + (i % 3) * 30) + i * 31) % h), 1 + (i % 2), 1);
      }
    } else if (dark > 0.6) {
      g.fillStyle = "#d8f27a";
      for (let i = 0, n = Math.round(h / 10); i < n; i++) {
        if (Math.floor(now / 600 + i * 3) % 4 === 0) continue;
        g.fillRect(X + (i * 37 + Math.floor(now / 1500)) % w, Y + ((i * 53 + Math.floor(now / 800)) % h), 1, 1);
      }
    }
    g.drawImage(wBuf, X, Y);
    g.restore();
  }

  // one sun and one moon for the whole building: low, seen from the 2F window at dawn and dusk,
  // high, seen from the top floors around midday or midnight; only the windows facing them see them
  function skyBodyAt(f) {
    return { x: Math.round(52 + f * 46), y: Math.round(50 - Math.sin(Math.PI * f) * 430) };
  }

  // a classic window: in the shop its pane is a hole (cut in drawRoom) onto the sky behind, so only the
  // frame, the cross and the sill are drawn; in a preview, with nowhere to look out from, it shows 2F's view
  function drawSkyWindow(c, wx, wy, now, wh = 29, p = {}) {
    const ih = wh - 2;
    if (c === g && Number.isFinite(p.y)) {
      R(c, wx, wy, 63, 1, INK); R(c, wx, wy + wh - 1, 63, 1, INK);
      R(c, wx, wy, 1, wh, INK); R(c, wx + 62, wy, 1, wh, INK);
    } else {
      R(c, wx, wy, 63, wh, INK);
      const P = worldParams(now);
      for (let r = 0; r < ih; r++) {
        let run = 0;
        let prev = null;
        for (let i = 0; i <= 61; i++) {
          const col = i < 61 ? String(worldRGB(43 + 1 + i, 38 + r, P)) : null;
          if (col !== prev) {
            if (prev) R(c, wx + 1 + i - run, wy + 1 + r, run, 1, `rgb(${prev})`);
            prev = col;
            run = 0;
          }
          run++;
        }
      }
    }
    R(c, wx + 31, wy + 1, 1, ih, INK);
    R(c, wx + 1, wy + Math.floor(wh / 2), 61, 1, INK);
    R(c, wx - 2, wy + wh, 67, 2, "#c08552");
    R(c, wx - 2, wy + wh + 2, 67, 1, INK);
  }
  // the panes the shop is cut open at this frame: every classic window not on a floor-length-window floor, the door's
  const windowHoles = () => [[7, 116, 5, 8], ...shop.plants
    .filter((p) => p.deco === "window" && !onGlassFloor(p))
    .map((p) => [44 + p.x - 74, 38 + p.y - 66, 61, 27])];

  function drawHangingVine(c, hx, topY, now) {
    const sw = Math.floor(now / 1100 + hx) % 2;
    R(c, hx, topY, 1, 6, "#8d6e63");
    R(c, hx - 4, topY + 6, 9, 4, INK);
    R(c, hx - 3, topY + 6, 7, 3, "#e8e2d4");
    for (let k = 0; k < 5; k++) {
      R(c, hx - 4 + (k % 2) * 6 + sw, topY + 10 + k * 2, 2, 2, k % 2 ? "#68b054" : "#4b8b3b");
    }
    R(c, hx - 3 + sw, topY + 10, 1, 8, "#4b8b3b");
    R(c, hx + 3 + sw, topY + 10, 1, 9, "#4b8b3b");
  }

  function drawRoom(now) {
    skyNow = skyState(new Date());
    // walls, wallpaper, props, stairs, roof and the greenery outside: one cached background layer
    g.drawImage(decorLayer(), 0, -yOff);
    // the open door, with the sky in its little window
    R(g, 3, 108, 13, 64, INK);
    R(g, 4, 109, 11, 62, "#b07a4a");
    R(g, 6, 115, 7, 10, INK);
    R(g, 12, 142, 2, 2, "#e6b84a");
    // every window is a hole the sky is laid into (drawWorld, after the night shade): nothing drawn later in the
    // room paints into it, and the night shade (source-atop) passes it by
    for (const [x, y, w, h] of windowHoles()) g.clearRect(x, y, w, h);
    drawDaylight(now);
    drawCritters(now);
    R(g, 0, GY, W, 1, INK);
  }

  // ---------- the shop as a vertical greenhouse (prototype v3) ----------
  // Everything in this block is background: it is painted before any pot, piece or person,
  // it is never hit-tested and never stored. Decoration has no ink outline and stays in soft,
  // wall-like tones; player flowers keep their ink outline, full colour, pot and badge, so the
  // things you can water and claim always read first.
  const FLOOR_THEMES = [
    { key: "shop", name: "花店", wall: "#fbf3e4", pat: "#f0e2c8", leaf: "#abc99b", leaf2: "#8db680", base: "#e3cfae" },
    { key: "nursery", name: "苗圃", wall: "#f7f1df", pat: "#e8d9b8", leaf: "#a6cb91", leaf2: "#86b374", base: "#dcc59d" },
    { key: "fern", name: "蕨厅", wall: "#eaf2e2", pat: "#d5e6c6", leaf: "#93bf84", leaf2: "#76a86b", base: "#c8dab6" },
    { key: "herb", name: "香草阁", wall: "#fbf2da", pat: "#f1e1b8", leaf: "#a9c58b", leaf2: "#8bab6d", base: "#e6cf9c" },
    { key: "succulent", name: "多肉台", wall: "#faeadc", pat: "#efd3bf", leaf: "#9fc4a3", leaf2: "#80a988", base: "#e2b89d" },
    { key: "jungle", name: "雨林", wall: "#e3f0e7", pat: "#cbe3d3", leaf: "#88ba90", leaf2: "#6a9f75", base: "#bcd8c4" },
    { key: "moon", name: "月光间", wall: "#eaeaf6", pat: "#d8d8ee", leaf: "#a0b9a9", leaf2: "#829f8f", base: "#cbcae3" },
  ];
  const GREEN_THEME = { key: "green", name: "温室", wall: "#e4f3ea", pat: "#c4e2ce", leaf: "#92c489", leaf2: "#72aa6a", base: "#8a6a4a" };
  const themeAt = (k) => (k === greenhouseFloor() - 1 ? GREEN_THEME : FLOOR_THEMES[k % FLOOR_THEMES.length]);
  function roomOf(k) {
    const fy = FLOOR_Y - k * STORY_H;
    return { fy, top: k >= topStory ? 31 - yOff : fy - STORY_H + 4, l: 18, r: W - 18 };
  }
  function seeded(n) {
    let s = n * 2654435761 % 2147483647 || 1;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }

  // tiny 3 x 5 digits for the floor plaques
  const DIGITS = {
    0: "111101101101111", 1: "010110010010111", 2: "111001111100111", 3: "111001111001111", 4: "101101111001001",
    5: "111100111001111", 6: "111100111101111", 7: "111001010010010", 8: "111101111101111", 9: "111101111001111",
    F: "111100110100100",
  };
  function glyphs(c, text, x, y, col) {
    for (const ch of text) {
      const m = DIGITS[ch];
      if (m) for (let i = 0; i < 15; i++) if (m[i] === "1") R(c, x + (i % 3), y + Math.floor(i / 3), 1, 1, col);
      x += 4;
    }
  }

  // ---- small painters ----
  function leafPair(c, x, y, a, b) { R(c, x, y, 2, 1, a); R(c, x + 1, y + 1, 1, 1, b); }
  function vineDown(c, x, y, len, T, rnd) {
    for (let i = 0; i < len; i++) {
      const sx = x + Math.round(Math.sin((i + x) / 4) * 1);
      R(c, sx, y + i, 1, 1, T.leaf2);
      if (i % 3 === 1) leafPair(c, i % 6 === 1 ? sx - 2 : sx + 1, y + i, T.leaf, T.leaf2);
    }
    R(c, x - 1, y + len, 3, 2, T.leaf);
  }
  function frond(c, x, y, len, a, curve, col) {
    let px = x, py = y;
    for (let i = 0; i < len; i++) {
      px += Math.cos(a); py -= Math.sin(a); a += curve;
      R(c, Math.round(px), Math.round(py), 1, 1, col);
      if (i % 2 === 0 && i > 1) {
        const L = Math.max(1, Math.round((len - i) / 4));
        for (let j = 1; j <= L; j++) {
          R(c, Math.round(px - Math.sin(a) * j), Math.round(py - Math.cos(a) * j), 1, 1, col);
          R(c, Math.round(px + Math.sin(a) * j), Math.round(py + Math.cos(a) * j), 1, 1, col);
        }
      }
    }
  }
  function bigLeaf(c, cx, cy, rx, ry, col, cut) {
    for (let y = -ry; y <= ry; y++) {
      const w = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2));
      R(c, cx - w, cy + y, w * 2 + 1, 1, col);
    }
    for (let i = -2; i <= 2; i++) {
      const yy = cy + i * Math.round(ry / 3);
      for (let j = 0; j < Math.round(rx * 0.55); j++) R(c, cx + rx - j - 1, yy + (j >> 2), 1, 1, cut);
    }
    R(c, cx, cy - ry + 1, 1, ry * 2 - 1, cut);
  }
  function fringe(c, k, T, rnd, gap) {
    const { top, l, r } = roomOf(k);
    for (let x = l + 2; x < r - 2; x += 2 + Math.floor(rnd() * gap)) {
      const len = 1 + Math.floor(rnd() * rnd() * 9);
      R(c, x, top, 1, len, T.leaf2);
      R(c, x - 1, top + len - 1, 1, 1, T.leaf);
      R(c, x + 1, top + len, 1, 1, T.leaf);
      if (len > 4) R(c, x + 1, top + 2, 1, 1, T.leaf);
    }
  }

  // ---- one room's wall, by theme ----
  function paintRoom(c, k) {
    const T = themeAt(k);
    const { fy, top, l, r } = roomOf(k);
    const rnd = seeded(k * 97 + 7);
    // things fixed to the wall (a board, a print, ivy on its trellis) are left out where a floor-length window
    // takes the wall; things hung from the ceiling (baskets, lanterns, bunting, vines) stay, in front of the glass
    const panes = glassRects().filter((g) => g[4] === k);
    const onPane = (x0, x1, y1) => panes.some(([gx, gy, gw]) => x1 > gx - 8 && x0 < gx + gw + 8 && y1 > gy - 9);
    R(c, l, top, r - l, fy - top, T.wall);
    switch (T.key) {
      case "shop": {
        for (let y = top + 5, row = 0; y < fy - 26; y += 9, row++) {
          for (let x = l + 5 + (row % 2) * 6; x < r - 4; x += 12) {
            R(c, x, y, 1, 3, T.pat); R(c, x - 1, y, 1, 1, T.pat); R(c, x + 1, y + 1, 1, 1, T.pat);
          }
        }
        // wainscot
        R(c, l, fy - 20, r - l, 20, "#efe3cf");
        R(c, l, fy - 21, r - l, 1, "#d9c6a8");
        for (let x = l + 8; x < r; x += 10) R(c, x, fy - 20, 1, 20, "#e3d4bc");
        // chalkboard of the day's flowers, in chalk too faint to compete
        const bx = 140;
        if (!onPane(bx, bx + 30, top + 30)) {
        R(c, bx, top + 10, 30, 20, "#b59670"); R(c, bx + 1, top + 11, 28, 18, "#5d7564");
        for (let i = 0; i < 4; i++) R(c, bx + 4, top + 14 + i * 4, 8 + ((i * 7) % 13), 1, "#8aa392");
        R(c, bx + 22, top + 14, 3, 3, "#c79aa5"); R(c, bx + 23, top + 17, 1, 3, "#8aa392");
        }
        // pegboard of tools
        const px = r - 52;
        R(c, px, top + 9, 34, 20, "#ead6b0");
        for (let y = top + 11; y < top + 28; y += 3) for (let x = px + 2; x < px + 33; x += 3) R(c, x, y, 1, 1, "#d8c095");
        R(c, px + 4, top + 12, 1, 9, "#a9825a"); R(c, px + 3, top + 20, 3, 5, "#b9b4ac");   // trowel
        R(c, px + 11, top + 12, 1, 7, "#9aa0a8"); R(c, px + 13, top + 12, 1, 7, "#9aa0a8"); R(c, px + 10, top + 19, 2, 3, "#d79a8c"); R(c, px + 13, top + 19, 2, 3, "#d79a8c"); // shears
        R(c, px + 19, top + 15, 8, 6, "#a7c3d4"); R(c, px + 27, top + 16, 4, 1, "#a7c3d4"); R(c, px + 21, top + 13, 4, 2, "#a7c3d4"); // can
        R(c, px + 20, top + 16, 1, 4, "#c8dbe6");
        break;
      }
      case "nursery": {
        for (let y = top; y < fy; y++) for (let x = l; x < r; x++) if ((x + y) % 10 === 0 || (x - y + 1000) % 10 === 0) R(c, x, y, 1, 1, T.pat);
        // ivy up the trellis from both corners
        for (const [x0, h] of [[l + 3, 40], [r - 6, 52], [150, 30]]) {
          if (onPane(x0 - 3, x0 + 3, fy)) continue;
          for (let i = 0; i < h; i++) {
            const x = x0 + Math.round(Math.sin(i / 5) * 2);
            R(c, x, fy - 3 - i, 1, 1, T.leaf2);
            if (i % 4 === 2) leafPair(c, i % 8 === 2 ? x - 2 : x + 1, fy - 3 - i, T.leaf, T.leaf2);
          }
        }
        // seed packet bunting
        const x0 = 138, x1 = r - 8;
        for (let x = x0; x <= x1; x++) R(c, x, top + 4 + Math.round(5 * Math.sin((Math.PI * (x - x0)) / (x1 - x0))), 1, 1, "#cdb894");
        const cols = ["#ecc8cd", "#cadcea", "#f1dfab", "#cfe3c2", "#e3d0ec"];
        for (let x = x0 + 10, i = 0; x < x1 - 4; x += 20, i++) {
          const y = top + 5 + Math.round(5 * Math.sin((Math.PI * (x - x0)) / (x1 - x0)));
          R(c, x, y, 6, 8, cols[i % cols.length]);
          R(c, x + 2, y + 3, 2, 3, T.leaf); R(c, x + 2, y + 2, 1, 1, T.leaf2);
        }
        break;
      }
      case "fern": {
        frond(c, l + 4, fy - 2, 34, 1.0, -0.025, T.pat);
        frond(c, l + 30, fy - 2, 26, 1.4, 0.02, T.pat);
        frond(c, r - 4, fy - 2, 36, 2.2, 0.025, T.pat);
        frond(c, 200, fy - 2, 30, 1.7, -0.02, T.pat);
        // hanging fern baskets
        for (const hx of [176, r - 34]) {
          R(c, hx - 4, top, 1, 12, "#c9b48f"); R(c, hx + 4, top, 1, 12, "#c9b48f");
          R(c, hx - 5, top + 12, 11, 4, "#cfae80"); R(c, hx - 4, top + 13, 9, 1, "#b8956a");
          for (let i = 0; i < 7; i++) frond(c, hx - 3 + i, top + 15, 6 + (i * 5) % 9, -1.2 - i * 0.12, 0.05, i % 2 ? T.leaf : T.leaf2);
        }
        break;
      }
      case "herb": {
        for (let x = l + 6; x < r; x += 10) R(c, x, top, 2, fy - top, T.pat);
        // drying herbs on a line under the ceiling
        R(c, 136, top + 6, r - 142, 1, "#c9b48f");
        const bunch = [[T.leaf, T.leaf2], ["#bba9d9", "#9d8ac6"], ["#c8d59a", "#a6b874"]];
        for (let x = 144, i = 0; x < r - 8; x += 15, i++) {
          const [a, b] = bunch[i % 3];
          R(c, x, top + 7, 1, 3, "#b08a5a"); R(c, x - 1, top + 9, 3, 1, "#c0695c");
          for (let j = 0; j < 7; j++) R(c, x - Math.floor(j / 2), top + 10 + j, Math.floor(j / 2) * 2 + 1, 1, j % 2 ? a : b);
        }
        // a calendar with today circled
        R(c, l + 6, top + 8, 13, 15, "#fffaf0"); R(c, l + 6, top + 8, 13, 3, "#d98f8f");
        for (let i = 0; i < 12; i++) R(c, l + 8 + (i % 4) * 3, top + 13 + Math.floor(i / 4) * 3, 1, 1, "#cbbfa8");
        R(c, l + 13, top + 15, 3, 3, "#e3a6a6");
        break;
      }
      case "succulent": {
        for (let y = top, row = 0; y < fy; y += 6, row++) {
          R(c, l, y, r - l, 1, T.pat);
          for (let x = l + (row % 2) * 6; x < r; x += 12) R(c, x, y, 1, 6, T.pat);
        }
        // macramé hanger with string-of-pearls
        const hx = r - 40;
        for (let i = 0; i < 14; i++) { R(c, hx - 5 + Math.floor(i / 3), top + i, 1, 1, "#d9c6a0"); R(c, hx + 5 - Math.floor(i / 3), top + i, 1, 1, "#d9c6a0"); }
        R(c, hx - 4, top + 14, 9, 5, "#d6a688"); R(c, hx - 3, top + 15, 7, 1, "#c48f70");
        for (const [dx, len] of [[-4, 14], [-1, 20], [2, 11], [4, 17]]) for (let i = 0; i < len; i += 2) R(c, hx + dx + (i % 4 ? 1 : 0), top + 19 + i, 1, 1, T.leaf);
        // a framed cactus print
        if (!onPane(146, 160, top + 30)) {
          R(c, 146, top + 12, 14, 18, "#c4a27a"); R(c, 147, top + 13, 12, 16, "#fff6e8");
          R(c, 152, top + 17, 3, 10, T.leaf); R(c, 150, top + 20, 2, 4, T.leaf); R(c, 155, top + 19, 2, 4, T.leaf); R(c, 153, top + 16, 1, 1, "#eaa7b8");
        }
        break;
      }
      case "jungle": {
        bigLeaf(c, l + 14, fy - 14, 14, 11, T.pat, T.wall);
        bigLeaf(c, r - 16, fy - 18, 16, 13, T.pat, T.wall);
        bigLeaf(c, 214, top + 14, 12, 9, T.pat, T.wall);
        for (const [x, len] of [[142, 30], [168, 18], [236, 36], [262, 22], [r - 8, 40]]) vineDown(c, x, top, len, T, rnd);
        break;
      }
      case "moon": {
        for (let i = 0; i < 70; i++) {
          const x = l + Math.floor(rnd() * (r - l)), y = top + 2 + Math.floor(rnd() * (fy - top - 8));
          if (i % 7 === 0) { R(c, x - 1, y, 3, 1, T.pat); R(c, x, y - 1, 1, 3, T.pat); } else R(c, x, y, 1, 1, T.pat);
        }
        // a painted crescent
        const mx = r - 34, my = top + 26;
        for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) if (x * x + y * y <= 81 && (x - 4) ** 2 + (y + 2) ** 2 > 50) R(c, mx + x, my + y, 1, 1, "#e5e0b8");
        // paper lantern and a star garland
        R(c, 170, top, 1, 8, "#c9c3b8"); R(c, 166, top + 8, 9, 9, "#f6ecc4"); R(c, 165, top + 10, 11, 5, "#f6ecc4"); R(c, 168, top + 9, 1, 7, "#eadbaa"); R(c, 172, top + 9, 1, 7, "#eadbaa");
        for (let x = 184; x < r - 50; x += 9) { const y = top + 4 + ((x / 9) % 2); R(c, x, y, 1, 1, "#d8d2a8"); R(c, x - 1, y + 1, 3, 1, "#e6deb0"); R(c, x, y + 2, 1, 1, "#d8d2a8"); }
        break;
      }
      case "green": {
        R(c, l, top + ((fy - top) >> 1), r - l, 1, T.pat);
        for (let x = l + 12; x < r; x += 22) {
          R(c, x, top, 1, fy - top, T.pat);
          R(c, x + 4, top + 4, 1, 5, "#ffffff"); R(c, x + 5, top + 3, 1, 3, "#ffffff");
          R(c, x + 6, top + ((fy - top) >> 1) + 4, 1, 3, "#ffffff");
        }
        // planting bed with a row of seedlings
        R(c, l, fy - 3, r - l, 3, "#8a6a4a"); R(c, l, fy - 4, r - l, 1, "#68b054");
        for (let x = l + 5; x < r - 3; x += 7 + Math.floor(rnd() * 5)) { R(c, x, fy - 6, 1, 2, T.leaf2); R(c, x - 1, fy - 7, 1, 1, T.leaf); R(c, x + 1, fy - 7, 1, 1, T.leaf); }
        // the little greenhouse sign
        R(c, l + 2, top + 3, 11, 8, INK); R(c, l + 3, top + 4, 9, 6, "#4b8b3b");
        R(c, l + 7, top + 6, 1, 3, "#ffffff"); R(c, l + 5, top + 5, 2, 1, "#ffffff"); R(c, l + 8, top + 6, 2, 1, "#ffffff");
        break;
      }
    }
    if (T.key !== "shop" && T.key !== "green") { R(c, l, fy - 3, r - l, 3, T.base); R(c, l, fy - 4, r - l, 1, T.pat); }
    plaque(c, k);
  }
  // the floor's plaque, right of the stairs; the greenhouse on top has its own sign instead of a number
  function plaque(c, k) {
    const { top } = roomOf(k);
    if (k === 0 || themeAt(k).key === "green") return;
    const n = String(k + 1) + "F";
    const w = n.length * 4 + 3;
    R(c, 134, top + 4 + (k >= topStory ? 4 : 0), w, 9, "#4f6fae"); R(c, 135, top + 5 + (k >= topStory ? 4 : 0), w - 2, 7, "#6d8fd0");
    glyphs(c, n, 136, top + 6 + (k >= topStory ? 4 : 0), "#ffffff");
  }

  // curtains, valances and leaves around a window, drawn in the window's first-stood coordinates (43..105, 37..65)
  function dressWindow(c, key, now) {
    const curtain = (a, b) => {
      for (let y = 38; y < 65; y++) {
        const w = y < 50 ? 6 - Math.floor((y - 38) / 3) : y < 53 ? 2 : Math.min(6, 2 + Math.floor((y - 53) / 3));
        R(c, 44, y, w, 1, (y >> 1) % 2 ? a : b);
        R(c, 105 - w, y, w, 1, (y >> 1) % 2 ? a : b);
      }
      R(c, 44, 51, 3, 1, "#c08552"); R(c, 102, 51, 3, 1, "#c08552");
    };
    const valance = (a, b) => { for (let x = 44; x < 105; x++) R(c, x, 38, 1, x % 6 < 3 ? 3 : 2, x % 12 < 6 ? a : b); };
    const sprig = (x, y, dir, l1, l2) => { for (let i = 0; i < 9; i++) { R(c, x + dir * i, y + (i >> 2), 1, 1, l2); if (i % 2) R(c, x + dir * i, y + (i >> 2) + 1, 1, 1, l1); } };
    switch (key) {
      case "shop": valance("#e8a3a3", "#fff1e6"); break;
      case "nursery": curtain("#dfeccf", "#cfe2bb"); sprig(44, 38, 1, "#94c489", "#6a9f62"); break;
      case "fern": sprig(44, 38, 1, "#94c489", "#6a9f62"); sprig(104, 38, -1, "#94c489", "#6a9f62"); sprig(44, 60, 1, "#94c489", "#6a9f62"); break;
      case "herb": curtain("#f3dfa0", "#fbf0cc"); break;
      case "succulent": valance("#e9b99a", "#fbe8da"); R(c, 74, 40, 1, 2, "#a07a5a"); break;
      case "jungle": sprig(44, 38, 1, "#7fb489", "#5c9468"); sprig(104, 38, -1, "#7fb489", "#5c9468"); sprig(104, 58, -1, "#7fb489", "#5c9468"); R(c, 50, 38, 1, 10, "#5c9468"); R(c, 98, 38, 1, 14, "#5c9468"); break;
      case "moon": curtain("#c9c6ea", "#dddbf3"); R(c, 74, 39, 1, 1, "#fff3b0"); break;
      case "green": R(c, 43, 37, 63, 1, "#ffffff"); break;
    }
  }

  // the roof: a red-framed glass gable over the top floor, with a gold finial
  function paintRoof(c) {
    const roofY = 31 - yOff;
    const apex = roofY - 29, base = roofY - 5, cx = W >> 1, half = (W >> 1) - 12;
    const hwAt = (y) => Math.round(3 + ((y - apex) / (base - apex)) * (half - 3));
    for (let y = apex; y <= base; y++) {
      const hw = hwAt(y);
      R(c, cx - hw - 1, y, hw * 2 + 2, 1, INK);
      if (y > apex) {
        const hp = hwAt(y - 1);
        R(c, cx - hp, y, hp * 2, 1, "#d7263d");
        if (y > apex + 2) {
          const hg = hwAt(y - 2) - 2;
          if (hg > 0) R(c, cx - hg, y, hg * 2, 1, y % 2 ? "#e4f3ea" : "#dcefe3");
        }
      }
    }
    // panes and glints
    for (let x = cx - half + 18; x < cx + half - 10; x += 18) {
      for (let y = apex + 3; y < base; y++) {
        const hg = hwAt(y - 2) - 2;
        if (Math.abs(x - cx) < hg) R(c, x, y, 1, 1, "#b9dcc5");
      }
    }
    for (let y = apex + 3; y < base; y++) { const hg = hwAt(y - 2) - 2; if (hg > 0) R(c, cx, y, 1, 1, "#b9dcc5"); }
    for (const gx of [cx - 70, cx - 34, cx + 22, cx + 58]) {
      const y = base - 6;
      if (Math.abs(gx - cx) < hwAt(y - 2) - 6) { R(c, gx, y, 1, 1, "#ffffff"); R(c, gx + 1, y - 1, 1, 1, "#ffffff"); R(c, gx + 2, y - 2, 1, 1, "#ffffff"); }
    }
    // eaves
    R(c, 10, base + 1, W - 20, 1, INK);
    R(c, 10, base + 2, W - 20, 2, "#d7263d");
    for (let x = 14; x < W - 12; x += 6) R(c, x, base + 2, 1, 2, "#b71c32");
    R(c, 10, base + 1, 1, 3, INK); R(c, W - 11, base + 1, 1, 3, INK);
    R(c, 12, roofY - 2, W - 24, 2, INK);
    // finial
    R(c, cx - 1, apex - 2, 2, 2, "#e6b84a"); R(c, cx, apex - 1, 1, 1, "#fff3b0");
  }

  // outside: a climbing vine up the right wall, a rose over the door, a sign, the plinth
  function paintOutside(c) {
    const roofY = 31 - yOff;
    const RW = W - 18;
    const vine = { leaf: "#86b878", leaf2: "#5f9455" };
    for (let y = GY - 1; y > roofY + 2; y--) {
      const x = RW + 7 + Math.round(Math.sin(y / 11) * 3 + Math.sin(y / 4) * 0.6);
      R(c, x, y, 1, 1, vine.leaf2);
      if (y % 4 === 0) {
        const side = (y >> 2) % 2 ? -3 : 2;
        R(c, x + side, y, 2, 2, vine.leaf); R(c, x + side + (side < 0 ? 0 : 1), y + 1, 1, 1, vine.leaf2);
      }
      if (y % 37 === 5) { R(c, x + 2, y - 1, 2, 2, "#f2b6c4"); R(c, x + 2, y - 1, 1, 1, "#fbe3ea"); }
    }
    for (let y = 106; y > roofY + 6; y--) {
      const x = 7 + Math.round(Math.sin(y / 9) * 3);
      R(c, x, y, 1, 1, vine.leaf2);
      if (y % 5 === 0) R(c, x + ((y / 5) % 2 ? -2 : 1), y, 2, 1, vine.leaf);
      if (y % 23 === 3) { R(c, x - 1, y - 1, 3, 2, "#f2a5a5"); R(c, x, y - 1, 1, 1, "#fbe3ea"); }
    }
    // hanging shop sign over the door: a little flower on a board
    R(c, 2, 92, 12, 1, "#5e3b20");
    R(c, 3, 93, 1, 3, "#8a5a32"); R(c, 12, 93, 1, 3, "#8a5a32");
    R(c, 2, 96, 12, 10, INK); R(c, 3, 97, 10, 8, "#f6ead2");
    R(c, 6, 98, 4, 3, "#e5484d"); R(c, 7, 99, 2, 1, "#ffd23f"); R(c, 7, 101, 2, 3, "#4f8f3f"); R(c, 5, 102, 2, 1, "#4f8f3f");
    // stone plinth under the walls
    R(c, 15, GY + 1, RW + 3 - 15, 3, "#b9ab95");
    for (let x = 17; x < RW + 2; x += 9) R(c, x, GY + 1, 1, 3, "#a3957f");
    R(c, 15, GY + 4, RW + 3 - 15, 1, "#8f826d");
  }

  // the floor beams, and between each two floors a ladder: two rails with rope-lashed rungs, a newel post where
  // it comes up through the floor, ivy up one rail, and a small touch of the floor's own on the other
  function paintStairsAndBeams(c) {
    const RW = W - 18;
    for (let k = 1; k <= topStory; k++) {
      const fy = FLOOR_Y - k * STORY_H;
      const lx = ladderX(k);
      const h0 = lx - 6, h1 = lx + 6; // the hole in the floor
      R(c, 18, fy, h0 - 18, 1, INK); R(c, 18, fy + 1, h0 - 18, 2, "#b07a4a"); R(c, 18, fy + 3, h0 - 18, 1, INK);
      R(c, h1, fy, RW - h1, 1, INK); R(c, h1, fy + 1, RW - h1, 2, "#b07a4a"); R(c, h1, fy + 3, RW - h1, 1, INK);
      for (let x = 24; x < RW; x += 17) if (x < h0 || x > h1) R(c, x, fy + 1, 1, 2, "#966639");
      // the newel post, with a turned cap
      R(c, lx + 7, fy - 7, 2, 7, "#8a5a32"); R(c, lx + 7, fy - 7, 1, 7, "#b07a4a");
      R(c, lx + 6, fy - 8, 4, 2, "#d4a373"); R(c, lx + 7, fy - 10, 2, 2, "#e2b07e"); R(c, lx + 6, fy - 1, 4, 1, "#5e3b20");
      const topRail = k === 1 ? fy : fy + 3;
      const len = fy + STORY_H - topRail;
      // rails, lit on their left edge
      for (const rx of [lx - 5, lx + 4]) { R(c, rx, topRail, 2, len, "#8a5a32"); R(c, rx, topRail, 1, len, "#a8713f"); }
      // rungs, each lashed to the rails with rope
      for (let ry = fy + 6; ry < fy + STORY_H; ry += 7) {
        R(c, lx - 3, ry, 7, 1, INK); R(c, lx - 3, ry + 1, 7, 1, "#c08552"); R(c, lx - 2, ry + 1, 3, 1, "#d49a64");
        R(c, lx - 5, ry + 1, 2, 1, "#d8c48a"); R(c, lx + 4, ry + 1, 2, 1, "#d8c48a");
        R(c, lx - 5, ry + 2, 1, 1, "#b8a46a"); R(c, lx + 5, ry + 2, 1, 1, "#b8a46a");
      }
      // ivy winding up the right rail
      const T = themeAt(k - 1);
      for (let y = fy + STORY_H - 2; y > fy + 4; y--) {
        if (y % 5 === 0) R(c, lx + 6, y, 2, 1, T.leaf);
        if (y % 5 === 2) R(c, lx + 3, y, 1, 2, T.leaf2);
      }
      // and on the left rail, something of this floor's own
      const mid = fy + 30;
      switch (k % 4) {
        case 0: { // a little pot hung on a hook
          R(c, lx - 8, mid, 3, 1, INK); R(c, lx - 8, mid + 1, 1, 3, "#8a6a4a");
          R(c, lx - 11, mid + 4, 7, 1, INK); R(c, lx - 10, mid + 5, 5, 3, "#c0653a"); R(c, lx - 10, mid + 5, 1, 3, "#d9825a");
          R(c, lx - 9, mid + 8, 3, 1, INK);
          R(c, lx - 10, mid + 2, 1, 2, T.leaf); R(c, lx - 8, mid + 1, 1, 3, T.leaf2); R(c, lx - 7, mid + 2, 1, 2, T.leaf);
          break;
        }
        case 1: { // a string of little lights down the rail
          const bulbs = ["#ffd166", "#ff8fab", "#7ec4f0", "#9be37a"];
          for (let i = 0, y = fy + 8; y < fy + STORY_H - 6; y += 6, i++) {
            R(c, lx - 6, y, 1, 3, "#5a4a3a");
            R(c, lx - 7, y + 3, 2, 2, bulbs[i % 4]); R(c, lx - 7, y + 3, 1, 1, "#ffffff");
          }
          break;
        }
        case 2: { // a ribbon tied in a bow, its tails hanging
          const rib = "#e07a8a", dk = "#b45566";
          R(c, lx - 6, fy + 10, 4, 2, rib);
          R(c, lx - 9, fy + 9, 3, 3, rib); R(c, lx - 9, fy + 9, 1, 1, dk); R(c, lx - 3, fy + 9, 3, 3, rib); R(c, lx - 1, fy + 9, 1, 1, dk);
          R(c, lx - 6, fy + 12, 1, 5, dk); R(c, lx - 4, fy + 12, 1, 7, rib);
          break;
        }
        default: { // a small lantern on a peg
          R(c, lx - 8, mid, 3, 1, "#5e3b20"); R(c, lx - 9, mid + 1, 1, 2, INK);
          R(c, lx - 11, mid + 3, 5, 1, INK); R(c, lx - 11, mid + 4, 1, 5, INK); R(c, lx - 7, mid + 4, 1, 5, INK);
          R(c, lx - 10, mid + 4, 3, 5, "#ffd98a"); R(c, lx - 10, mid + 4, 1, 2, "#fff3c4"); R(c, lx - 11, mid + 9, 5, 1, INK);
        }
      }
    }
  }

  // ---------- floor-length windows ----------
  // On a floor set to "full", every window installed there is drawn as a floor-length window, right where it
  // is: the casing takes the window's own width, its head is the window's top, and the glass runs down to the
  // floor in one clear pane. Moving the window moves it; switching the floor back changes nothing but the
  // drawing. The glass is a hole in the cached background the sky is laid into (drawWorld), cut only where the
  // wall itself was (its paint and pattern): what hangs from the ceiling stays in front of it, and paintRoom()
  // leaves out what would have been fixed to that wall. The frame is a wooden casing: a capped head, two jambs
  // on plinth blocks, a threshold on the floor, a dark reveal inside, lit from the upper left like the shop.
  // [x, y, w, h, k]: the glass on every floor-length-window floor
  const paneRect = ([x0, x1], k) => { const fy = FLOOR_Y - k * STORY_H; return [x0, fy - 44, x1 - x0, 41, k]; };
  const glassRects = () => {
    const out = [];
    for (let k = 0; k <= topStory; k++) for (const sp of panesOn(k, shop.plants, W, glassFloor)) out.push(paneRect(sp, k));
    return out;
  };
  // where the ladder from story k - 1 up to story k stands
  const ladderX = (k) => ladderAt(k, shop.plants, W, glassFloor);
  // the glass of window p alone (while placing it), or null
  const glassOf = (p) => (p && p.deco === "window" && onGlassFloor(p) ? paneRect(paneOf(p, W), storyOf(p.y)) : null);
  // make the pixels of one colour set inside a rect see-through (alpha 0..255), in the cached background
  function seeThrough(c, x, y, w, h, tones, alpha) {
    const keys = new Set(tones.map((t) => hexRgb(t).join(",")));
    const img = c.getImageData(x, y + yOff, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] && keys.has(d[i] + "," + d[i + 1] + "," + d[i + 2])) d[i + 3] = alpha;
    c.putImageData(img, x, y + yOff);
  }
  // the shop's woods, darkest to lightest (the stairs and beams use the middle three)
  const WOOD = ["#5e3b20", "#8a5a32", "#b07a4a", "#c98d5c", "#e2b07e"];
  function paintGlass(c, [x, y, w, h, k], ghost = false) {
    const T = themeAt(k);
    const fy = roomOf(k).fy;
    if (ghost) R(c, x, y, w, h, "rgba(200,215,240,0.8)"); // the one being placed: pale glass
    else seeThrough(c, x, y, w, h, [T.wall, T.pat, T.base, "#efe3cf", "#d9c6a8", "#e3d4bc"], 0);
    const X0 = x - 6, X1 = x + w + 5; // the casing's outer columns
    // a soft shadow the casing throws on the wall, right and below its head
    R(c, X1 + 1, y - 6, 1, fy - y + 6, "rgba(70,45,25,0.12)");
    // jambs: outline, a lit edge, the board, its shaded edge, then the reveal into the glass
    for (const [jx, dir] of [[X0, 1], [X1, -1]]) {
      R(c, jx, y - 6, 1, fy - y + 6, INK);
      R(c, jx + dir, y - 6, 1, fy - y + 6, dir > 0 ? WOOD[4] : WOOD[1]);
      R(c, jx + dir * 2, y - 6, 1, fy - y + 6, WOOD[3]);
      R(c, jx + dir * 3, y - 6, 1, fy - y + 6, WOOD[2]);
      R(c, jx + dir * 4, y - 6, 1, fy - y + 6, dir > 0 ? WOOD[1] : WOOD[2]);
      R(c, jx + dir * 5, y - 1, 1, h + 1, WOOD[0]); // the reveal
      // a plinth block at the foot, a step wider, where the jamb meets the floor
      const bx = dir > 0 ? jx - 1 : jx - 5;
      R(c, bx, fy - 8, 7, 1, INK); R(c, bx, fy - 7, 7, 1, WOOD[4]); R(c, bx, fy - 6, 7, 6, WOOD[2]); R(c, bx + (dir > 0 ? 6 : 0), fy - 6, 1, 6, WOOD[1]);
      R(c, dir > 0 ? bx : bx + 6, fy - 8, 1, 8, INK);
    }
    // the head: a cap that overhangs the casing, a board, a shadow line under the cap, the reveal
    R(c, X0 - 2, y - 9, X1 - X0 + 5, 1, INK);
    R(c, X0 - 2, y - 8, X1 - X0 + 5, 1, WOOD[4]);
    R(c, X0 - 2, y - 7, X1 - X0 + 5, 1, WOOD[1]);
    R(c, X0 - 2, y - 9, 1, 3, INK); R(c, X1 + 2, y - 9, 1, 3, INK);
    R(c, X0 + 1, y - 6, X1 - X0 - 1, 1, WOOD[3]);
    R(c, X0 + 1, y - 5, X1 - X0 - 1, 3, WOOD[2]);
    R(c, X0 + 1, y - 2, X1 - X0 - 1, 1, WOOD[1]);
    R(c, x - 1, y - 1, w + 2, 1, WOOD[0]);
    // the threshold: one board the width of the casing, its top edge catching the light
    R(c, X0 + 5, fy - 3, X1 - X0 - 9, 1, WOOD[4]);
    R(c, X0 + 5, fy - 2, X1 - X0 - 9, 1, WOOD[2]);
    R(c, X0 + 5, fy - 1, X1 - X0 - 9, 1, WOOD[1]);
    // the casing's depth falls on the glass as a faint shadow along its top and left edges
    R(c, x, y, w, 1, "rgba(60,35,20,0.28)");
    R(c, x, y + 1, 1, h - 1, "rgba(60,35,20,0.2)");
    // and the glass shows itself by a few pixels of light, only at the corners
    const hi = "rgba(255,255,255,0.6)", lo = "rgba(255,255,255,0.32)";
    R(c, x + 3, y + 2, 3, 1, hi); R(c, x + 2, y + 3, 1, 2, hi); R(c, x + 8, y + 2, 1, 1, lo);
    R(c, x + w - 4, y + h - 3, 1, 2, lo); R(c, x + w - 6, y + h - 2, 2, 1, lo);
  }

  let decorCache = null;
  let decorKey = "";
  function decorLayer() {
    const key = [W, H, yOff, topStory, greenhouseFloor(), glassRects().map((r) => r.join(",")).join(";"),
      Array.from({ length: topStory }, (_, i) => ladderX(i + 1)).join(",")].join("|");
    if (decorCache && key === decorKey) return decorCache;
    decorKey = key;
    decorCache = decorCache || document.createElement("canvas");
    decorCache.width = W;
    decorCache.height = H;
    const c = decorCache.getContext("2d");
    c.clearRect(0, 0, W, H);
    c.save();
    c.translate(0, yOff);
    for (let k = 0; k <= topStory; k++) paintRoom(c, k);
    for (const r of glassRects()) paintGlass(c, r);
    // the greenhouse's panes let the sky through, faintly green
    for (let k = 0; k <= topStory; k++) {
      if (themeAt(k).key !== "green") continue;
      const { fy, top, l, r } = roomOf(k);
      seeThrough(c, l, top, r - l, fy - top - 4, [GREEN_THEME.wall], 60);
    }
    paintStairsAndBeams(c);
    for (let k = 0; k <= topStory; k++) {
      const T = themeAt(k);
      fringe(c, k, T, seeded(k * 31 + 3), T.key === "jungle" || T.key === "fern" || T.key === "green" ? 4 : T.key === "shop" ? 14 : 8);
    }
    // 1F shimenawa rope by the door
    R(c, 18, 107, 17, 2, "#d8c48a");
    for (const sx of [21, 30]) { R(c, sx, 109, 3, 5, "#ffffff"); R(c, sx + 1, 111, 2, 3, "#d8d2c7"); }
    const RW = W - 18;
    R(c, 15, 31 - yOff, 3, 107 - (31 - yOff), INK);
    R(c, RW, 31 - yOff, 3, GY - (31 - yOff), INK);
    paintRoof(c);
    paintOutside(c);
    c.restore();
    return decorCache;
  }

  // daylight falls in through every window as stepped, warm beams; dust drifts in them
  function drawDaylight(now) {
    if (isNight() || !skyNow || skyNow.dark > 0.6) return;
    const a = 0.3 * (1 - skyNow.dark);
    g.save();
    g.globalAlpha = a;
    for (const p of shop.plants) {
      if (p.deco !== "window") continue;
      const dx = p.x - 74, dy = p.y - 66;
      const fy = floorOf(p.y);
      if (onGlassFloor(p)) continue; // a glass floor is all light already
      const y0 = 69 + dy;
      for (let y = y0; y < fy - 1; y++) {
        const s = Math.round((y - y0) * 0.75);
        const x0 = 47 + dx + s, x1 = Math.min(W - 19, 103 + dx + s);
        if (x1 > x0) R(g, x0, y, x1 - x0, 1, (y >> 1) % 2 ? "#ffe8a0" : "#fff0bf");
      }
      g.globalAlpha = Math.min(0.8, a * 4);
      for (let i = 0; i < 4; i++) {
        const t = ((now / (9000 + i * 1700)) + i * 0.27) % 1;
        const yy = y0 + Math.round(t * (fy - y0 - 4));
        R(g, 55 + dx + i * 12 + Math.round((yy - y0) * 0.75) + Math.round(Math.sin(now / 1300 + i) * 2), yy, 1, 1, "#fffbe8");
      }
      g.globalAlpha = a;
    }
    g.restore();
  }

  // small lives to notice: a snail, a ladybird, a sparrow on the roof, a moth by the lamp at night
  function drawCritters(now) {
    for (let k = 0; k <= topStory; k++) {
      const T = themeAt(k);
      const { fy, top, r } = roomOf(k);
      if (T.key === "fern") {
        const x = 140 + (Math.floor(now / 2600) % (r - 160));
        const y = fy - 7;
        R(g, x, y + 3, 6, 1, "#d6c7aa"); R(g, x + 5, y + 1, 1, 2, "#d6c7aa"); R(g, x + 6, y, 1, 1, "#b8a886");
        R(g, x + 1, y, 4, 3, "#c9a27a"); R(g, x + 2, y + 1, 2, 1, "#a5805a"); R(g, x + 3, y, 1, 1, "#e0c49c");
      }
      if (T.key === "nursery") {
        const t = Math.floor(now / 1800) % 30;
        const x = 236 + t, y = top + 18 + (t >> 1);
        R(g, x, y, 2, 2, "#d9786f"); R(g, x + 1, y, 1, 1, "#7a4a45");
      }
      if (T.key === "herb" && Math.floor(now / 4000) % 3 !== 0) {
        // a bee visiting the lavender
        const x = 160 + Math.round(Math.sin(now / 900) * 10), y = top + 22 + Math.round(Math.sin(now / 430) * 3);
        R(g, x, y, 3, 2, "#e9c75a"); R(g, x + 1, y, 1, 2, "#7a6a4a"); R(g, x, y - 1, 2, 1, (now >> 7) % 2 ? "#ffffff" : "#e8f0f6");
      }
      if (isNight() && T.key !== "green" && k % 3 === 1) {
        const lx = Math.max(156, W - 110) + Math.round(Math.sin(now / 300 + k) * 6), ly = top + 7 + Math.round(Math.cos(now / 410 + k) * 3);
        R(g, lx, ly, 1, 1, "#efe7cf"); R(g, lx - 1 + ((now >> 6) % 2), ly - 1, 1, 1, "#d8cfb4"); R(g, lx + 1 - ((now >> 6) % 2), ly - 1, 1, 1, "#d8cfb4");
      }
    }
    // the sparrow on the roof hops now and then
    const roofY = 31 - yOff;
    const cx = W >> 1, half = (W >> 1) - 12, apex = roofY - 29, base = roofY - 5;
    const bx = cx + 40;
    const by = Math.round(apex + ((40 - 3) / (half - 3)) * (base - apex)) - 2;
    const hop = now % 5200 < 260 ? 1 : 0;
    const peck = now % 5200 > 2600 && now % 5200 < 3000;
    R(g, bx, by - 2 - hop, 4, 3, "#a98b6c"); R(g, bx + 3, by - 3 - hop, 2, 2, "#a98b6c"); R(g, bx + 4, by - 3 - hop, 1, 1, INK);
    R(g, bx + 5, by - (peck ? 1 : 2) - hop, 1, 1, "#e6b84a"); R(g, bx - 1, by - 2 - hop, 1, 1, "#8a6d52"); R(g, bx + 1, by + 1 - hop, 1, 1, "#e0b48a");
  }

  // ---------- the built-in pieces ----------
  // Each piece is drawn where it first stood (x0, y0) and shifted to wherever it is now.
  // `ceil` (ceiling pieces only) is the ceiling above it, in those same first-stood coordinates.
  const FIXTURE_ART = {
    counter: { x0: 76, y0: 172, draw(c, now, p) {
      R(c, 37, 136, 78, 1, INK);
      R(c, 38, 137, 76, 2, "#d4a373");
      R(c, 37, 139, 78, 1, INK);
      R(c, 39, 140, 74, 32, "#a97142");
      R(c, 38, 140, 1, 32, INK);
      R(c, 113, 140, 1, 32, INK);
      for (let x = 50; x < 112; x += 12) R(c, x, 142, 1, 28, "#8a5a32");

      // the café menu board hanging on the counter front: click it for drinks and seed packs
      {
        const on = (hover && hover.kind === "prop" && hover.p === p && hover.id === "cafe") || (editor.dataset.for === "cafe" && editor.classList.contains("open"));
        const sway = Math.round(Math.sin(now / 900) * 0.6);
        const bx = 63 + sway;
        R(c, bx + 6, 141, 1, 3, INK);
        R(c, bx + 19, 141, 1, 3, INK);
        R(c, bx - 1, 144, 28, 19, on ? "#4b8b3b" : INK);
        R(c, bx, 145, 26, 17, "#3c4a3e");
        R(c, bx, 145, 26, 1, "#56665a");
        // coffee cup with steam
        R(c, bx + 3, 152, 7, 6, "#fff6e0"); R(c, bx + 3, 152, 7, 1, "#8a5a34");
        R(c, bx + 10, 153, 2, 1, "#fff6e0"); R(c, bx + 11, 154, 1, 2, "#fff6e0"); R(c, bx + 10, 156, 2, 1, "#fff6e0");
        R(c, bx + 2, 158, 9, 1, "#cdc4b3");
        const st = Math.floor(now / 500) % 2;
        R(c, bx + 4 + st, 148, 1, 2, "#d9d4cc"); R(c, bx + 7 - st, 147, 1, 3, "#d9d4cc");
        // strawberry milk carton
        R(c, bx + 15, 150, 6, 8, "#ff9fb6"); R(c, bx + 15, 149, 6, 1, "#ffffff"); R(c, bx + 16, 148, 4, 1, "#ffffff");
        R(c, bx + 17, 152, 2, 2, "#e5484d"); R(c, bx + 17, 151, 2, 1, "#68b054"); R(c, bx + 20, 150, 1, 8, "#e0708e");
        // chalk prices
        for (let i = 0; i < 3; i++) R(c, bx + 23, 149 + i * 3, 2, 1, "#e8e4d8");
      }

      // offering-box seed box
      const seedHover = (hover && hover.kind === "prop" && hover.p === p && hover.id === "seedbox") || (mode && mode.kind === "plant");
      R(c, 41, 122, 20, 14, seedHover ? "#4b8b3b" : INK);
      R(c, 42, 123, 18, 12, "#7a4a26");
      R(c, 42, 123, 18, 3, "#5c3a21");
      for (let i = 0; i < 9; i++) R(c, 43 + i * 2, 124, 1, 2, "#2a1a0e");
      R(c, 42, 129, 18, 1, "#e6b84a");
      R(c, 45, 122, 2, 1, "#e84a5f");
      R(c, 51, 122, 2, 1, "#f4b41a");
      R(c, 56, 122, 2, 1, "#68b054");
      {
        const glint = (now % 5000) / 5000;
        if (glint < 0.25) R(c, 43 + Math.floor(glint * 4 * 16), 130, 1, 1, "#ffffff");
      }

      // donut
      if (donutBites >= 3 && now > donutBackAt) donutBites = 0;
      R(c, 62, 135, 15, 1, "#c9c3b8");
      R(c, 63, 134, 13, 1, "#ffffff");
      if (donutBites < 3) {
        const maxX = 73 - donutBites * 2;
        const rows = [
          [66, 72, 129, "#ff8fab"], [65, 73, 130, "#ff8fab"], [65, 73, 131, "#ff8fab"],
          [66, 72, 132, "#d9a066"], [67, 71, 133, "#b97f45"],
        ];
        for (const [x0, x1, y, col] of rows) {
          for (let x = x0; x <= Math.min(x1, maxX); x++) {
            const hole = (y === 130 || y === 131) && x >= 68 && x <= 70;
            R(c, x, y, 1, 1, hole ? "#c97a8c" : col);
          }
        }
        R(c, 66, 130, 1, 1, "#ffffff");
        if (maxX >= 72) R(c, 72, 131, 1, 1, "#4ea8de");
        R(c, 67, 129, 1, 1, "#f4b41a");
      }

      // sukiyaki pot with steam
      R(c, 80, 133, 12, 3, "#55504a");
      R(c, 77, 127, 18, 1, INK);
      R(c, 78, 128, 16, 5, INK);
      R(c, 79, 128, 14, 4, "#3a3631");
      R(c, 79, 127, 3, 1, "#c2854a");
      R(c, 83, 127, 2, 1, "#ffffff");
      R(c, 86, 127, 3, 1, "#68b054");
      R(c, 90, 127, 2, 1, "#c2854a");
      R(c, 76, 129, 2, 1, INK);
      R(c, 94, 129, 2, 1, INK);
      for (let k = 0; k < 3; k++) {
        const t = ((now / 1400) + k / 3) % 1;
        const sy = 125 - t * 14;
        const sx = 81 + k * 5 + Math.round(Math.sin(now / 400 + k * 2) * 1.2);
        R(c, sx, sy, 1, 2, t > 0.6 ? "#ece8e1" : "#d9d4cc");
      }

      // the shop cat (喵) with a red bow
      const catAwake = now < catAwakeUntil || (hover && hover.kind === "prop" && hover.p === p && hover.id === "cat");
      R(c, 99, 130, 10, 6, INK);
      R(c, 100, 131, 8, 5, "#e07a3c");
      R(c, 101, 133, 4, 3, "#ffffff");
      R(c, 96, 128, 6, 7, INK);
      R(c, 97, 129, 4, 5, "#e07a3c");
      R(c, 96, 127, 2, 2, INK);
      R(c, 100, 127, 2, 2, INK);
      R(c, 97, 125, 2, 2, RED);
      R(c, 100, 125, 2, 2, RED);
      R(c, 99, 126, 1, 1, "#a81c30");
      if (catAwake) {
        R(c, 97, 131, 1, 1, INK);
        R(c, 99, 131, 1, 1, INK);
      } else {
        R(c, 97, 131, 3, 1, INK);
        const z = (now % 3000) / 3000;
        if (z < 0.6) R(c, 94 - Math.floor(z * 6), 124 - Math.floor(z * 10), 2, 1, "#bdb6aa");
      }
      const tail = Math.floor(now / (catAwake ? 200 : 900)) % 2;
      R(c, 108, 131 - tail, 4, 2, INK);
      R(c, 109, 131 - tail, 2, 1, "#e07a3c");
    } },
    poster: { x0: 70, y0: 122, draw(c) {
      R(c, 64, 107, 12, 15, INK);
      R(c, 65, 108, 10, 13, "#fff5e6");
      R(c, 68, 110, 4, 2, "#ffffff");
      R(c, 67, 112, 6, 2, "#ffe0ea");
      R(c, 68, 114, 4, 2, "#d9a066");
      R(c, 69, 116, 2, 2, "#d9a066");
      R(c, 70, 118, 1, 1, "#c08552");
    } },
    window: { x0: 74, y0: 66, draw(c, now, p) {
      // on a floor-length-window floor the window is part of the room's cached background (paintGlass);
      // only the one being placed or moved is drawn here
      if (c === g && onGlassFloor(p)) {
        if (!p.id) { c.save(); c.translate(74 - p.x, 66 - p.y); paintGlass(c, glassOf(p), true); c.restore(); } // in scene coordinates
        return;
      }
      drawSkyWindow(c, 43, 37, now, 29, p);
      // each floor dresses its window its own way (inside the window's own box)
      if (c === g) dressWindow(c, themeAt(storyOf(p.y)).key, now);
    } },
    tank: { x0: 96, y0: 66, draw(c, now, p) {
      R(c, 90, 52, 13, 1, INK);
      R(c, 89, 53, 1, 12, INK);
      R(c, 103, 53, 1, 12, INK);
      R(c, 90, 65, 13, 1, INK);
      R(c, 90, 53, 13, 12, "#eaf6f9");
      R(c, 90, 56, 13, 9, "#c7e8f1");
      R(c, 91, 57, 1, 4, "#ffffff");
      // the jellyfish living in this tank (state.jellies), each a little swimmer in its own colours
      drawTankSwimmers(c, now, p);
    } },
    board: { x0: 53, y0: 94, draw(c, now, p) {
      const boardHover = hover && hover.kind === "prop" && hover.p === p;
      R(c, 45, 74, 16, 20, boardHover ? RED : INK);
      R(c, 46, 75, 14, 18, "#c49a6c");
      R(c, 48, 77, 6, 5, "#ffffff");
      R(c, 53, 83, 6, 6, "#fff8d6");
      R(c, 47, 86, 5, 5, "#ffe0ea");
      R(c, 50, 77, 1, 1, RED);
      R(c, 55, 83, 1, 1, "#4ea8de");
      R(c, 49, 86, 1, 1, "#4b8b3b");
      R(c, 49, 79, 4, 1, "#bdb6aa");
      R(c, 54, 86, 4, 1, "#bdb6aa");
    } },
    clock: { x0: 97, y0: 87, draw(c) {
      const d = new Date();
      const hr = d.getHours();
      R(c, 91, 74, 13, 13, INK);
      R(c, 92, 75, 11, 11, "#ffffff");
      {
        const m = d.getMinutes();
        const h = (hr % 12) + m / 60;
        const am = (m / 60) * Math.PI * 2 - Math.PI / 2;
        const ah = (h / 12) * Math.PI * 2 - Math.PI / 2;
        for (let i = 1; i <= 4; i++) R(c, 97 + Math.round(Math.cos(am) * i), 80 + Math.round(Math.sin(am) * i), 1, 1, INK);
        for (let i = 1; i <= 2; i++) R(c, 97 + Math.round(Math.cos(ah) * i), 80 + Math.round(Math.sin(ah) * i), 1, 1, RED);
        R(c, 97, 80, 1, 1, INK);
      }
    } },
    pendant: { x0: 114, y0: 57, draw(c, now, p, ceil) {
      R(c, 114, ceil, 1, 52 - ceil, INK);
      R(c, 109, 52, 11, 4, INK);
      R(c, 110, 52, 9, 3, RED);
      R(c, 111, 52, 2, 1, "#ff6b6b");
      R(c, 113, 56, 3, 1, lampOn ? "#fff3b0" : "#d9d4cc");
    } },
    vine: { x0: 156, y0: 55, draw(c, now, p, ceil) {
      drawHangingVine(c, 156, ceil, now);
    } },
  };

  // the ceiling over a story: the roof on the top floor, else 66 px above its floor
  function ceilingOf(k) {
    return k >= topStory ? 31 - yOff : FLOOR_Y - k * STORY_H - CEIL;
  }

  function drawFixture(ctx, p, y, now) {
    const a = FIXTURE_ART[p.deco];
    if (!a) return;
    const dx = p.x - a.x0;
    const dy = y - a.y0;
    const ceil = (ctx === g ? ceilingOf(storyOf(y)) : y - FIXTURES[p.deco].h) - dy;
    ctx.save();
    ctx.translate(dx, dy);
    a.draw(ctx, now, p, ceil);
    ctx.restore();
  }

  // ---------- avatars ----------
  function makeAvatar(p, enterFromDoor) {
    const now = performance.now();
    const y = Number.isFinite(p.y) ? p.y : GY;
    return {
      sid: p.sid,
      name: p.name || "路人",
      avatar: p.avatar || "",
      charms: Array.isArray(p.charms) ? p.charms : [],
      look: Array.isArray(p.look) ? p.look : [0, 0, 0],
      sprite: validSprite(p.sprite) ? p.sprite : "",
      x: enterFromDoor ? 20 : p.x,
      y: enterFromDoor ? GY : y,
      tx: p.x,
      ty: y,
      face: 1,
      walking: false,
      pose: null,
      poseUntil: 0,
      carry: null,
      carryUntil: 0,
      bubble: "",
      bubbleUntil: 0,
      bubbleEl: null,
      breathAt: now + 2000 + Math.random() * 6000,
      arrive: null,
      leaving: false,
    };
  }

  // ---------- hand-drawn characters ----------
  // a character is CHAR_W x CHAR_H pixels, one hex digit per pixel into CPAL, drawn facing right
  // with its feet on the bottom row; keep in step with CHAR_LEN in src/index.ts
  const CHAR_W = 13;
  const CHAR_H = 20;
  const CHAR_LEN = CHAR_W * CHAR_H;
  const CPAL = [null, INK, "#ffffff", RED, "#ff8fab", "#f4b41a", "#4ea8de", "#4b8b3b",
    "#9b5de5", SKIN, "#e0ac69", "#8d5524", "#5c3a21", "#c8a27a", "#35302b", "#e8e2d4"];
  const validSprite = (s) => validDrawing(s, CHAR_LEN);
  let mySprite = store.get("fs_sprite", "");
  if (!validSprite(mySprite)) mySprite = "";

  const spriteCache = new Map();
  function spriteCanvas(sprite, flip) {
    const key = sprite + (flip ? "<" : ">");
    let c = spriteCache.get(key);
    if (!c) {
      c = document.createElement("canvas");
      c.width = CHAR_W;
      c.height = CHAR_H;
      const ctx = c.getContext("2d");
      const palette = drawingPalette(sprite, CHAR_LEN, CPAL);
      for (let r = 0; r < CHAR_H; r++) {
        for (let col = 0; col < CHAR_W; col++) {
          const v = parseInt(sprite[r * CHAR_W + col], 16);
          if (v) R(ctx, flip ? CHAR_W - 1 - col : col, r, 1, 1, palette[v]);
        }
      }
      if (spriteCache.size > 200) spriteCache.clear();
      spriteCache.set(key, c);
    }
    return c;
  }

  // the random outfit turned into a drawing, so the editor starts from what you look like now
  function spriteFromLook(look) {
    const c = document.createElement("canvas");
    c.width = CHAR_W;
    c.height = CHAR_H;
    const ctx = c.getContext("2d");
    drawBody(ctx, 6, CHAR_H - 1, 1, look, false, 0);
    const d = ctx.getImageData(0, 0, CHAR_W, CHAR_H).data;
    const rgb = CPAL.map((h) => h && [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    let out = "";
    for (let i = 0; i < CHAR_LEN; i++) {
      if (d[i * 4 + 3] < 128) { out += "0"; continue; }
      let best = 1;
      let bestD = Infinity;
      for (let k = 1; k < 16; k++) {
        const dd = (rgb[k][0] - d[i * 4]) ** 2 + (rgb[k][1] - d[i * 4 + 1]) ** 2 + (rgb[k][2] - d[i * 4 + 2]) ** 2;
        if (dd < bestD) { bestD = dd; best = k; }
      }
      out += best.toString(16);
    }
    return out;
  }

  function drawAvatar(a, now) {
    const x = Math.round(a.x);
    const f = a.face >= 0 ? 1 : -1;
    const b = Math.round(a.y) - 1;
    if (validSprite(a.sprite)) {
      const hop = a.walking && Math.floor(now / 140) % 2 ? 1 : 0; // a little hop while walking
      g.drawImage(spriteCanvas(a.sprite, f < 0), x - 6, b - CHAR_H + 1 - hop);
    } else {
      drawBody(g, x, b, f, a.look, a.walking, now);
    }
    drawDoing(a, x, b, f, now);
  }

  function drawBody(g, x, b, f, look, walking, now) {
    const hair = HAIR[look[0] % 8];
    const cloth = CLOTH[look[1] % 8];
    const acc = look[2] % 4;
    const step = walking ? Math.floor(now / 140) % 2 : 0;

    // legs
    R(g, x - 2, b - 2, 2, step ? 2 : 3, INK);
    R(g, x + 1, b - 2, 2, step ? 3 : 2, INK);
    if (!walking) R(g, x + 1, b, 2, 1, INK);
    // body
    R(g, x - 4, b - 9, 9, 7, INK);
    R(g, x - 3, b - 8, 7, 5, cloth);
    if (cloth === RED) {
      R(g, x - 3, b - 8, 1, 4, "#ffffff");
      R(g, x + 3, b - 8, 1, 4, "#ffffff");
      R(g, x - 1, b - 8, 3, 1, "#f4b41a");
    }
    // head
    R(g, x - 4, b - 16, 9, 8, INK);
    R(g, x - 3, b - 14, 7, 5, SKIN);
    R(g, x - 3, b - 15, 7, 2, hair);
    R(g, x - 3, b - 13, 1, 3, hair);
    R(g, x + 3, b - 13, 1, 3, hair);
    R(g, f > 0 ? x - 3 : x + 2, b - 13, 2, 4, hair);
    R(g, x + f, b - 12, 1, 1, INK);
    R(g, x + 2 * f, b - 12, 1, 1, INK);
    R(g, x + 2 * f, b - 10, 1, 1, "#ffb3c1");
    if (acc === 1) {
      R(g, x - 6, b - 19, 4, 4, INK);
      R(g, x + 3, b - 19, 4, 4, INK);
      R(g, x - 5, b - 18, 3, 2, RED);
      R(g, x + 4, b - 18, 3, 2, RED);
      R(g, x - 2, b - 18, 5, 2, "#a81c30");
    } else if (acc === 2) {
      R(g, x - 4, b - 18, 2, 2, hair);
      R(g, x + 3, b - 18, 2, 2, hair);
      R(g, x - 4, b - 17, 1, 1, "#ff8fab");
      R(g, x + 4, b - 17, 1, 1, "#ff8fab");
    } else if (acc === 3) {
      R(g, x + 2 * f - (f < 0 ? 1 : 0), b - 17, 2, 2, "#ff8fab");
      R(g, x + 2 * f - (f < 0 ? 1 : 0), b - 17, 1, 1, "#ffd166");
    }
  }

  function drawDoing(a, x, b, f, now) {
    // what they are doing
    const posing = a.pose && now < a.poseUntil;
    if (posing && a.pose === "water") {
      const cx = x + f * 6;
      R(g, cx - 2, b - 11, 5, 4, INK);
      R(g, cx - 1, b - 10, 3, 2, "#d48c46");
      R(g, cx + f * 3, b - 12, 2, 1, "#d48c46");
      if (Math.floor(now / 120) % 2) R(g, cx + f * 4, b - 11, 1, 1, "#4ea8de");
    } else if (posing && a.pose === "plant") {
      R(g, x + f * 5, b - 4, 2, 2, "#5c4028");
    }
    let top = b - 19;
    if (a.carry && now < a.carryUntil) {
      R(g, x - 4, b - 17, 1, 2, SKIN);
      R(g, x + 4, b - 17, 1, 2, SKIN);
      drawPlant(g, { ...a.carry, x, status: "bloom", id: 0 }, b - 18, now, true);
      top = b - 42;
    } else if (a.carry) {
      a.carry = null;
    }
    if (me && a.sid === me.sid) {
      R(g, x - 1, top - 3, 3, 1, "#bdb6aa");
      R(g, x, top - 2, 1, 1, "#bdb6aa");
    }

    // breath puffs on cold days
    const month = new Date().getMonth();
    if ((month >= 10 || month <= 1) && !a.walking && now > a.breathAt) {
      a.breathAt = now + 5000 + Math.random() * 8000;
      for (let i = 0; i < 4; i++) {
        parts.push({ x: x + f * 5, y: b - 11, vx: f * (0.08 + Math.random() * 0.08), vy: -0.04 - Math.random() * 0.04,
          gr: 0, life: 50 + i * 10, c: i % 2 ? "#e6e3de" : "#f1efea", s: 1 });
      }
    }
  }

  function updateAvatars(dt) {
    for (const a of avatars.values()) {
      const dy = a.ty - a.y;
      if (Math.abs(dy) > 0.4) {
        // one ladder at a time: walk to the ladder up (or down) from this floor, climb to the next floor, go on
        const up = dy < 0;
        const rel = (FLOOR_Y - a.y) / STORY_H;
        const seg = up ? Math.floor(rel + 1e-6) + 1 : Math.ceil(rel - 1e-6);
        const lx = ladderX(Math.max(1, Math.min(topStory, seg)));
        const onFloor = Math.abs(rel - Math.round(rel)) < 1e-3;
        const dx = lx - a.x;
        if (onFloor && Math.abs(dx) > 0.6) {
          const step = Math.sign(dx) * Math.min(Math.abs(dx), WALK_SPEED * dt);
          a.x += step;
          a.face = Math.sign(step) || a.face;
          a.walking = true;
        } else {
          a.x = lx;
          const stop = FLOOR_Y - (up ? seg : seg - 1) * STORY_H; // the floor this ladder leads to
          const goal = up ? Math.max(a.ty, stop) : Math.min(a.ty, stop);
          const gy = goal - a.y;
          a.y = Math.abs(gy) <= WALK_SPEED * dt ? goal : a.y + Math.sign(gy) * WALK_SPEED * dt;
          a.walking = true;
        }
        continue;
      }
      a.y = a.ty;
      const d = a.tx - a.x;
      if (Math.abs(d) > 0.4) {
        const step = Math.sign(d) * Math.min(Math.abs(d), WALK_SPEED * dt);
        a.x += step;
        a.face = Math.sign(step) || a.face;
        a.walking = true;
      } else {
        a.x = a.tx;
        a.walking = false;
        if (a.leaving) {
          if (a.bubbleEl) a.bubbleEl.remove();
          avatars.delete(a.sid);
          continue;
        }
        if (a.arrive) {
          const cb = a.arrive;
          a.arrive = null;
          cb();
        }
      }
    }
  }

  function myAvatar() {
    return me ? avatars.get(me.sid) : null;
  }

  function walkTo(x, cb, faceTo, y = FLOOR_Y) {
    const a = myAvatar();
    const tx = Math.round(Math.min(FLOOR_X1, Math.max(FLOOR_X0, x)));
    const ty = floorOf(y);
    if (!a) { if (cb) cb(); return; }
    a.tx = tx;
    a.ty = ty;
    store.set("fs_pos", { x: tx, y: ty });
    a.arrive = () => {
      if (faceTo !== undefined) a.face = Math.sign(faceTo - a.x) || a.face;
      if (cb) cb();
    };
    send({ type: "move", x: tx, y: ty });
  }

  function standBy(p) {
    const fy = floorOf(p.y);
    const x = p.y === fy ? p.x + (myAvatar() && myAvatar().x > p.x ? 10 : -10) : p.x;
    return { x, y: fy };
  }

  // ---------- particles & icons ----------
  function burst(x, y, colors, n, spread = 1, up = 1, gr = 0.03) {
    for (let i = 0; i < n; i++) {
      parts.push({
        x: x + (Math.random() - 0.5) * 8, y,
        vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 0.2,
        gr, life: 26 + Math.random() * 16, c: colors[i % colors.length], s: i % 5 === 0 ? 2 : 1,
      });
    }
  }

  function rain(x, y) {
    for (let i = 0; i < 16; i++) {
      parts.push({
        x: x + (Math.random() - 0.5) * 10, y: y - Math.random() * 6,
        vx: (Math.random() - 0.5) * 0.2, vy: 0.3 + Math.random() * 0.4,
        gr: 0.04, life: 20 + Math.random() * 8, c: i % 3 ? "#4ea8de" : "#90e0ef", s: 1,
      });
    }
  }

  function icon(kind, x, y) {
    icons.push({ kind, x, y, life: 50 });
  }

  function drawFx() {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gr;
      p.life -= 1;
      R(g, p.x, p.y, p.s, p.s, p.c);
      if (p.life <= 0) parts.splice(i, 1);
    }
    for (let i = icons.length - 1; i >= 0; i--) {
      const ic = icons[i];
      ic.y -= 0.15;
      ic.life -= 1;
      const x = Math.round(ic.x);
      const y = Math.round(ic.y);
      if (ic.kind === "heart") {
        R(g, x - 2, y, 2, 2, "#e84a5f");
        R(g, x + 1, y, 2, 2, "#e84a5f");
        R(g, x - 1, y + 1, 3, 2, "#e84a5f");
        R(g, x, y + 3, 1, 1, "#e84a5f");
      } else if (ic.kind === "drop") {
        R(g, x, y, 1, 1, "#4ea8de");
        R(g, x - 1, y + 1, 3, 2, "#4ea8de");
      } else if (ic.kind === "no") {
        for (let k = 0; k < 4; k++) {
          R(g, x - 2 + k, y + k, 1, 1, RED);
          R(g, x + 1 - k, y + k, 1, 1, RED);
        }
      } else {
        R(g, x, y, 1, 3, "#4b8b3b");
        R(g, x - 1, y + 1, 3, 1, "#68b054");
      }
      if (ic.life <= 0) icons.splice(i, 1);
    }
  }

  // ---------- placement ----------
  // where an item being placed lands near the pointer; item = { kind, deco }
  function snap(lx, ly, ignoreId, item = {}) {
    const roofY = 31 - yOff;
    if (lx < WALL.x0 - 12 || lx > WALL.x1 + 12 || ly < roofY - 12 || ly > FLOOR_Y + 12) return null;
    const kind = item.kind || "flower";
    const { w, h, mount } = sizeOf(item);
    const half = w >> 1;
    let x = Math.round(Math.min(W - 19 - (w - half), Math.max(19 + half, lx)));
    let y = Math.round(ly + ((item.deco || paintedFixtureKey(item.art)) ? h / 2 : 11)); // the pointer holds the item by its middle
    const k = Math.max(0, Math.min(topStory, Math.floor((FLOOR_Y + 6 - y) / STORY_H)));
    const fy = FLOOR_Y - k * STORY_H;
    const others = shop.plants.filter((p) => p.id !== ignoreId);
    // The whole visible window is a target, not just a narrow strip at the sill.
    // Prefer the nearest free position so a nearby pot does not block the entire sill.
    const windows = (mount === "flower" || mount === "sill") ? others.filter((o) => {
      if (o.deco !== "window" || onGlassFloor(o)) return false; // a floor-length window has no sill to snap to
      const b = boxOf(o);
      return lx >= b.l - 8 && lx <= b.r + 8 && ly >= b.t - 8 && ly <= o.y + 12;
    }).sort((a, b) => Math.abs(ly - a.y) - Math.abs(ly - b.y)) : [];
    for (const win of windows) {
      const b = boxOf(win);
      const minX = b.l + 2 + half;
      const maxX = b.r - 2 - (w - half);
      const wanted = Math.round(Math.min(maxX, Math.max(minX, x)));
      const candidates = Array.from({ length: maxX - minX + 1 }, (_, i) => minX + i)
        .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
      const freeX = candidates.find((candidate) => spotAllowed({ ...item, id: ignoreId ?? -1, kind, x: candidate, y: win.y }, others));
      if (freeX !== undefined) return { x: freeX, y: win.y, ok: true };
    }
    if (windows.length) {
      const win = windows[0];
      const b = boxOf(win);
      return { x: Math.round(Math.min(b.r - 2 - (w - half), Math.max(b.l + 2 + half, x))), y: win.y, ok: false };
    }
    if (mount === "floor") {
      y = fy;
    } else if (mount === "ceiling") {
      y = fy - CEIL + h;
    } else if (mount === "wall") {
      // a window hung over pots on the wall puts its sill under them
      if (item.deco === "window") {
        const pot = others.find((p) => !p.deco && storyOf(p.y) === k && p.y !== fy && Math.abs(p.y - y) <= 6 && Math.abs(p.x - x) <= half - 8);
        if (pot) y = pot.y;
      }
      y = Math.min(fy - 2, Math.max(fy - CEIL + h, y));
    } else if (mount === "jelly") {
      y = Math.min(fy - 7, Math.max(fy - 44, y));
    } else if (mount === "flower" && Math.abs(y - fy) <= 7) {
      y = fy;
    } else if (mount === "sill") {
      // on the floor, or hung in a basket in front of floor-length glass
      const glass = panesOn(k, others, W, glassFloor).some(([a, b]) => x + half > a && x - half < b);
      y = glass && y < fy - 7 ? Math.min(fy - 7, Math.max(fy - 44, y)) : fy;
    } else {
      // line up with other pots on this wall
      let bestD = 5;
      let bestY = null;
      for (const p of others) {
        if ((p.kind || "flower") !== "flower" || p.deco || storyOf(p.y) !== k || p.y === fy || Math.abs(p.x - x) > 40) continue;
        const d = Math.abs(p.y - y);
        if (d < bestD) { bestD = d; bestY = p.y; }
      }
      if (bestY !== null) y = bestY;
      y = Math.min(fy - 7, Math.max(fy - 44, y));
    }
    const ok = spotAllowed({ id: ignoreId ?? -1, ...item, kind, x, y }, others);
    return { x, y, ok };
  }

  // flowers hung on a wall stand on a little shelf, as does anything left on the sill of a window that a
  // floor-length window hides; floors and visible window sills need none
  function hasShelf(p) {
    const pot = (p.kind || "flower") === "flower" && !p.deco;
    if (!pot && !(isFixture(p.deco) && sizeOf(p).mount === "sill")) return false; // a pot, or a tank off its sill
    const d = ((FLOOR_Y - p.y) % STORY_H + STORY_H) % STORY_H;
    return d !== 0 && !shop.plants.some((o) => onSill(p, o) && !onGlassFloor(o));
  }

  // Something that would hang on the wall but is in front of a floor-length window's glass hangs from that
  // window's head instead, on two cords: nothing moves, nothing floats. Returns the glass top, or 0.
  function overGlass(p) {
    if (!onGlassFloor(p) || p.deco === "window") return 0;
    const { mount } = sizeOf(p);
    if (mount !== "wall" && !hasShelf(p)) return 0;
    const b = boxOf(p), k = storyOf(p.y);
    const r = glassRects().find(([gx, gy, gw, , gk]) => gk === k && b.r > gx - 6 && b.l < gx + gw + 6 && b.b > gy);
    return r ? r[1] : 0;
  }
  function cords(x0, x1, top, y) {
    for (const x of [x0, x1]) { R(g, x, top - 1, 1, y - top + 1, "#8a6a4a"); R(g, x, top - 1, 1, 1, "#5e3b20"); }
  }
  function hangersFor(p) {
    const top = overGlass(p);
    if (!top || hasShelf(p)) return;
    const b = boxOf(p);
    cords(b.l + 2, b.r - 3, top, b.t);
  }

  // a little wooden bracket under every pot hung on the wall; in front of a floor-length window's glass, a
  // woven basket hung from the window's head on two cords
  function shelfUnder(p) {
    if (!hasShelf(p)) return;
    const { x, y } = p;
    const top = overGlass(p);
    if (top) {
      cords(x - 7, x + 7, top, y - 3);
      // the basket: a rim, three woven rows that narrow, a dark bottom
      R(g, x - 8, y - 3, 17, 1, INK);
      R(g, x - 8, y - 2, 17, 1, "#e0b27a");
      for (let r = 0; r < 3; r++) {
        const half = 8 - (r >> 1);
        R(g, x - half, y - 1 + r, 1, 1, INK); R(g, x + half, y - 1 + r, 1, 1, INK);
        for (let i = -half + 1; i < half; i++) R(g, x + i, y - 1 + r, 1, 1, (i + r) & 1 ? "#a8743f" : "#c99a5e");
      }
      R(g, x - 6, y + 2, 13, 1, INK);
      return;
    }
    R(g, x - 7, y, 15, 2, "#c08552");
    R(g, x - 7, y + 2, 15, 1, INK);
    // legs at the ends, so the planter's avatar fits between them
    R(g, x - 7, y + 3, 2, 4, "#7f5539");
    R(g, x - 5, y + 3, 1, 2, "#7f5539");
    R(g, x + 6, y + 3, 2, 4, "#7f5539");
    R(g, x + 5, y + 3, 1, 2, "#7f5539");
  }

  // what the pointer is carrying while placing or moving
  function modeItem() {
    return { kind: mode.itemKind || "flower", deco: mode.deco || "", art: mode.art, season: mode.season || "" };
  }

  function drawGhost(now) {
    if (!mode || !mode.ghost) return;
    const gh = mode.ghost;
    g.globalAlpha = 0.55 + 0.2 * Math.sin(now / 200);
    const item = { ...modeItem(), x: gh.x, y: gh.y, id: 0, art: mode.art, pot: mode.pot, status: mode.kind === "move" ? mode.status : "bloom" };
    shelfUnder(item);
    drawItem(g, item, gh.y, now, true);
    if (mode.kind === "plant") drawBadge(item, gh.y, xUser && xUser.avatar);
    else drawBadge(item, gh.y, (shop.plants.find((p) => p.id === mode.id) || {}).avatar);
    g.globalAlpha = 1;
    brackets(frameOf(item), gh.ok ? "#4b8b3b" : RED);
  }

  // what a piece covers on screen: its box, or for a floor-length window its whole height down to the floor
  function frameBox(p) {
    const gl = glassOf(p);
    return gl ? { l: gl[0] - 8, r: gl[0] + gl[2] + 7, t: gl[1] - 9, b: gl[1] + gl[3] + 2 } : boxOf(p);
  }
  // the corner marks around a pot, or around a bigger piece's whole box
  function frameOf(p) {
    if (!isFixture(p.deco) && !paintedFixtureKey(p.art)) return { l: p.x - 8, r: p.x + 8, t: p.y - 24, b: p.y };
    const b = frameBox(p);
    return { l: b.l - 2, r: b.r + 1, t: b.t - 2, b: b.b + 1 };
  }

  function brackets(f, c) {
    R(g, f.l, f.t, 3, 1, c);
    R(g, f.l, f.t, 1, 3, c);
    R(g, f.r - 2, f.t, 3, 1, c);
    R(g, f.r, f.t, 1, 3, c);
    R(g, f.l, f.b, 3, 1, c);
    R(g, f.l, f.b - 2, 1, 3, c);
    R(g, f.r - 2, f.b, 3, 1, c);
    R(g, f.r, f.b - 2, 1, 3, c);
  }

  function sayMine(text) {
    const a = myAvatar();
    if (!a) return;
    a.bubble = text;
    a.bubbleUntil = performance.now() + 3500;
  }
  const greenhouseHint = () => (greenhouseFloor() ? "反季花请放在顶楼温室" : "温室尚未开放，反季花暂时无法摆放");

  // ---------- perks: what I bought at the counter (the server keeps it; see src/perks.ts) ----------
  let menu = null; // /api/drinks
  let myPerks = { purchases: 0, seeds: [], charms: {}, shown: [], granted: false, greenhouse: false };
  let onPerks = null; // the open panel that wants to redraw when my perks change
  const greenhouseOpenForMe = () => !!(myPerks.greenhouse || (me && me.isOwner));
  const GREENHOUSE_LOCKED = "温室还没对你开放：在一楼柜台买点什么就能解锁";
  const lockedGreenhouseAt = (y) => !greenhouseOpenForMe() && !!greenhouseFloor() && storyOf(y) + 1 === greenhouseFloor();
  // the current season is free; another season needs the greenhouse and that season's seed pack
  const canPlantSeason = (season) => !season || season === nowSeason() || !!(me && me.isOwner)
    || (greenhouseOpenForMe() && myPerks.seeds.includes(season));
  // a charm as a tiny picture for the name tag, made once per drink
  const charmUrls = {};
  function charmUrl(key) {
    if (charmUrls[key] || !menu) return charmUrls[key];
    const d = menu.drinks.find((x) => x.key === key);
    if (!d) return "";
    return (charmUrls[key] = charmCanvas([...menu.ring, ...d.art], 1).toDataURL());
  }
  function charmCanvas(rows, scale = 2) {
    const c = document.createElement("canvas");
    c.width = rows[0].length;
    c.height = rows.length;
    const g = c.getContext("2d");
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (menu.pal[ch]) { g.fillStyle = menu.pal[ch]; g.fillRect(x, y, 1, 1); } }));
    c.style.width = c.width * scale + "px";
    c.style.height = c.height * scale + "px";
    c.className = "charm-art";
    return c;
  }

  function startPlacing(m) {
    closePop();
    closeEmotes();
    if (m.itemKind === "flower" && m.season && m.season !== nowSeason()) sayMine(greenhouseHint());
    mode = m;
    mode.ghost = null;
    $(GROUPS[groupOf(m.itemKind || "flower")].btn).classList.add("on");
    cv.style.touchAction = "none"; // fingers drag the flower instead of scrolling the page
  }

  function stopPlacing() {
    // putting a freshly claimed flower back means it stays where it was
    if (mode && mode.carry) { const a = myAvatar(); if (a) a.carry = null; }
    mode = null;
    $("#b-plant").classList.remove("on");
    $("#b-decor").classList.remove("on");
    cv.style.touchAction = "";
  }

  function confirmPlacing(gh) {
    const m = mode;
    if (m.pending) return;
    lastTry = { x: gh.x, y: gh.y - 24 };
    if (m.kind === "plant") {
      if (!send({ type: "plant", kind: m.itemKind || "flower", deco: m.deco || undefined, art: m.art, pot: m.pot, note: m.note, season: m.season || undefined, x: gh.x, y: gh.y })) return;
      stopPlacing();
    } else {
      m.pending = send({ type: "relocate", id: m.id, x: gh.x, y: gh.y });
      return;
    }
    const st = standBy(gh);
    walkTo(st.x, null, gh.x, st.y);
  }
  let lastTry = null;

  // ---------- hit testing ----------
  // the parts of the built-in pieces that do something when clicked, where each piece first stood
  const FIXTURE_PROPS = {
    counter: [
      { id: "seedbox", x: 40, y: 120, w: 22, h: 17 },
      { id: "donut", x: 62, y: 127, w: 15, h: 10 },
      { id: "pot", x: 76, y: 122, w: 20, h: 14 },
      { id: "cat", x: 95, y: 123, w: 18, h: 14 },
      { id: "cafe", x: 39, y: 140, w: 74, h: 32 },
    ],
    board: [{ id: "board", x: 45, y: 74, w: 16, h: 20 }],
    tank: [{ id: "bowl", x: 88, y: 51, w: 16, h: 16 }],
    pendant: [{ id: "lamp", x: 108, y: 50, w: 13, h: 8 }],
    poster: [{ id: "poster", x: 64, y: 107, w: 12, h: 15 }],
  };

  // the owner arranging furniture: every piece opens its move / remove card instead of doing its trick
  let arranging = false;
  function setArranging(on) {
    arranging = on;
    $("#b-owner").classList.toggle("on", on);
    if (!on && mode?.kind === "move" && mode.itemKind === "furniture") stopPlacing();
  }

  function canMove(p) {
    if (me?.isOwner && p.kind === "furniture") return arranging;
    const mine = me && me.owner && p.owner === me.owner;
    return !!mine || !!(me && me.isOwner);
  }

  function hitTest(lx, ly) {
    const roofY = 31 - yOff;
    const list = [...avatars.values()].reverse();
    for (const a of arranging ? [] : list) {
      if (a.leaving) continue;
      if (lx >= a.x - 5 && lx <= a.x + 5 && ly >= a.y - 20 && ly <= a.y) return { kind: "avatar", a };
    }
    // pots and small things first, so a pot on a window sill is picked before the window
    for (let i = shop.plants.length - 1; i >= 0; i--) {
      const p = shop.plants[i];
      if (p.deco || p.y - 16 < roofY) continue;
      if (paintedFixtureKey(p.art)) {
        const b = boxOf(p);
        if (lx >= b.l && lx < b.r && ly >= b.t && ly < b.b) return { kind: "plant", p };
        continue;
      }
      if (lx >= p.x - 6 && lx <= p.x + 6 && ly >= p.y - 23 && ly <= p.y + 1) return { kind: "plant", p };
    }
    const fixtures = shop.plants.filter((p) => p.deco && FIXTURE_ART[p.deco])
      .sort((a, b) => sizeOf(a).w * sizeOf(a).h - sizeOf(b).w * sizeOf(b).h);
    for (const p of fixtures) {
      const b = frameBox(p);
      const inside = lx >= b.l && lx < b.r && ly >= b.t && ly <= b.b;
      if (inside && canMove(p)) return { kind: "plant", p };
      if (arranging && me?.isOwner) continue;
      const dx = p.x - FIXTURE_ART[p.deco].x0;
      const dy = p.y - FIXTURE_ART[p.deco].y0;
      for (const pr of FIXTURE_PROPS[p.deco] || []) {
        const x = lx - dx;
        const y = ly - dy;
        if (x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h) return { kind: "prop", id: pr.id, p, dx, dy };
      }
    }
    return null;
  }

  function inBuilding(lx, ly) {
    const roofY = 31 - yOff;
    return lx >= 3 && lx <= W - 9 && ly >= roofY - 12 && ly <= GY + 1;
  }

  function toScene(clientX, clientY) {
    const r = shell.getBoundingClientRect();
    const sx = r.width / W;
    const sy = r.height / H;
    return { lx: (clientX - r.left) / sx, ly: (clientY - r.top) / sy - yOff, rect: r, s: sx };
  }

  function toClient(lx, ly) {
    const r = shell.getBoundingClientRect();
    const sx = r.width / W;
    const sy = r.height / H;
    return { x: r.left + lx * sx, y: r.top + (ly + yOff) * sy };
  }

  // ---------- popovers ----------
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // panels stay at the pixel font's native 12px on every screen
  function uiZoom() {
    return 1;
  }

  function placePanel(el, cx, cy) {
    el.classList.add("open");
    const z = uiZoom(el);
    const w = el.offsetWidth * z;
    const h = el.offsetHeight * z;
    let left = Math.round(cx - w / 2);
    let top = Math.round(cy - h - 12);
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    if (top < 8) top = Math.min(window.innerHeight - h - 8, Math.round(cy + 16));
    el.style.left = left + "px";
    el.style.top = top + "px";
  }

  function closePop() {
    pop.classList.remove("open");
    pop.innerHTML = "";
    popFor = null;
  }

  function openPlantPop(p) {
    closeEmotes();
    popFor = { kind: "plant", id: p.id };
    const mine = me && me.owner && p.owner === me.owner;
    const flower = (p.kind || "flower") === "flower";
    const movable = canMove(p);
    const removable = movable;
    const tpl = p.deco ? templates.find((t) => t.key === p.deco) : templates.find((t) => t.art === p.art);
    const title = p.deco ? (tpl || {}).name || "家具" : flower ? (tpl ? tpl.name : "手绘的花") : (p.kind === "jelly" ? "水母" : "家具");
    const no = tpl && flower ? String(templates.filter((t) => (t.kind || "flower") === "flower").indexOf(tpl) + 1).padStart(2, "0") : "";
    const floor = Math.floor((FLOOR_Y - p.y) / STORY_H) + 1;
    const stage = { seed: 1, sprout: 2, bloom: 3 }[p.status] || 3;
    const stageName = { seed: "种子", sprout: "发芽", bloom: "开花" }[p.status] || "";
    const who = p.handle
      ? `<a class="who" href="https://x.com/${encodeURIComponent(p.handle)}" target="_blank" rel="noopener">${p.avatar ? `<img class="av" src="${esc(avatarSrc(p.avatar))}" alt="" />` : ""}<span>${esc(p.plantedBy || p.handle)}</span></a>`
      : `<span>${esc(p.plantedBy || "路人")}</span>`;
    const facts = [
      flower || p.plantedBy ? `<div>${PX.icon("plant", 12)}<span class="who">${who}</span> 种的</div>` : "",
      p.season ? `<div>${PX.icon("sun", 12)}${SEASON_NAMES[p.season]}季花 · ${floor === greenhouseFloor() ? "顶楼温室" : floor + "F"}</div>` : `<div>${PX.icon("pin", 12)}${floor === greenhouseFloor() ? "顶楼温室" : floor + "F"}</div>`,
      p.claimedBy ? `<div>${PX.icon("heart", 12)}${esc(p.claimedBy)} 认领了</div>` : "",
    ].join("");
    pop.innerHTML = `
      <div class="pw-title t-sun"><span class="pw-badge">${PX.icon(flower ? "bloom" : "gear", 18)}</span>
        <span class="pw-name">${flower ? "花朵档案" : "物品"}</span><span class="pw-sub">${flower ? "FLOWER" : "ITEM"}</span><span class="pw-seam"></span>
        <span class="pw-keys"><button class="pw-key" data-a="close" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
      <div class="pop-body">
        <div class="pop-head">
          <div class="pop-well r${tpl && tpl.rare ? tpl.rare : 1}">${no ? `<span class="no">${no}</span>` : ""}<div class="pop-art-slot"></div></div>
          <div class="pop-info">
            <b class="display">${esc(title)}</b>
            ${flower ? `<div class="pop-stat"><span>成长</span><span class="meter ${p.status === "bloom" ? "bloom" : ""}">${[1, 2, 3].map((i) => `<i class="${i <= stage ? "on" : ""}"></i>`).join("")}</span></div>
            <div class="pop-stat"><span>浇水</span><span class="meter blue">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= Math.min(5, p.water || 0) ? "on" : ""}"></i>`).join("")}</span></div>` : ""}
            <div class="pop-facts">${facts}</div>
          </div>
        </div>
        ${p.note ? `<div class="pop-note"><span>${esc(p.note)}</span></div>` : ""}
        ${flower || movable ? `<div class="pop-acts">
          ${flower ? `<button class="pb ${p.status === "bloom" ? "blue" : "sage"} wide" data-a="water">${PX.icon("water", 12)}浇水</button>` : ""}
          ${flower && p.status === "bloom" && !mine && !p.claimedBy ? `<button class="pb sun wide" data-a="claim">${PX.icon("heart", 12)}认领</button>` : ""}
          ${flower ? `<button class="pb sage sq" data-a="share" aria-label="分享到 Flower Feed" title="分享到 Flower Feed">${PX.icon("feed", 12)}</button>` : ""}
          ${p.deco === "tank" ? `<button class="pb blue wide" data-a="tank">${PX.icon("jelly", 12)}看看水母</button>` : ""}
          ${movable ? `<button class="pb sq" data-a="move" aria-label="挪位置" title="挪位置">${PX.icon("back", 12)}</button>` : ""}
          ${removable ? `<button class="pb rose sq" data-a="remove" aria-label="移除" title="移除">${PX.icon("trash", 12)}</button>` : ""}
        </div>` : ""}
      </div>`;
    const art = itemCanvas(p, 88, 88);
    art.className = "pop-art";
    pop.querySelector(".pop-art-slot").replaceWith(art);
    pop.onclick = (e) => {
      const btn = e.target.closest("[data-a]");
      if (!btn) return;
      const a = btn.dataset.a;
      const cur = shop.plants.find((q) => q.id === p.id);
      if (a === "tank") { closePop(); openTank(cur || p); return; }
      if (a === "share") { if (window.FlowerFeed) window.FlowerFeed.share(cur || p, { name: title, no, rare: tpl && tpl.rare, floor }); closePop(); return; }
      closePop();
      if (!cur) return;
      const st = standBy(cur);
      if (a === "water") walkTo(st.x, () => send({ type: "water", id: cur.id }), cur.x, st.y);
      else if (a === "claim") walkTo(st.x, () => send({ type: "claim", id: cur.id }), cur.x, st.y);
      else if (a === "move") startPlacing({ kind: "move", itemKind: cur.kind || "flower", deco: cur.deco || "", season: cur.season || "", id: cur.id, art: cur.art, pot: cur.pot, status: cur.status });
      else if (a === "remove") { send({ type: "remove", id: cur.id }); tone([440, 330], 0.05); }
    };
    const c = toClient(p.x, frameOf(p).t);
    placePanel(pop, c.x, c.y);
  }

  function ledgerLine(e) {
    const a = `<b>${esc(e.actor)}</b>`;
    const t = `<b>${esc(e.target || "路人")}</b>`;
    if (e.kind === "plant" && e.target === "jelly") return `${ico("seed")} ${a} 放了一只水母`;
    if (e.kind === "adopt") return `${ico("seed")} ${a} 认养了水母 ${t}`;
    if (e.kind === "release") return `${ico("drop")} ${a} 放生了水母 ${t}`;
    if (e.kind === "plant" && e.target === "furniture") return `${ico("seed")} ${a} 搬来一件家具`;
    if (e.kind === "plant") return `${ico("seed")} ${a} 种下一盆花`;
    if (e.kind === "water") return e.actor === e.target ? `${ico("drop")} ${a} 给自己的花浇了水` : `${ico("drop")} ${a} 给 ${t} 的花浇了水`;
    return `${ico("flower")} ${a} 认领了 ${t} 的花`;
  }

  function openLedger(ax = 53, ay = 75) {
    closeEmotes();
    popFor = { kind: "ledger" };
    pop.innerHTML = `
      <div class="pop-head">
        <div class="pop-info">${ico("seed")} ${shop.stats.seeds}　${ico("flower")} ${shop.stats.claimed}　(｡･ω･｡) ${shop.stats.online || 1}</div>
        <button class="x-btn" data-a="close" aria-label="关闭">×</button>
      </div>
      <div class="ledger">${shop.ledger.map((e) => `<div>${ledgerLine(e)}</div>`).join("")}</div>`;
    pop.onclick = (e) => { if (e.target.closest("[data-a=close]")) closePop(); };
    const c = toClient(ax, ay);
    placePanel(pop, c.x, c.y);
  }

  function closeEmotes() {
    emotesEl.classList.remove("open");
  }

  // your name is kept in this browser and shown to everyone under your little person
  let nameFlashUntil = 0;
  function setName(name) {
    name = Array.from(name.trim()).slice(0, 12).join("");
    if (name === myName) return false;
    myName = name;
    store.set("fs_name", myName);
    const a = myAvatar();
    if (a) a.name = myName || "路人";
    send({ type: "profile", name: myName || "路人", look: myLook });
    nameFlashUntil = performance.now() + 2500;
    return true;
  }

  function openEmotes(cx, cy) {
    closePop();
    emotesEl.innerHTML =
      `<div class="pw-title t-rose"><span class="pw-badge">${PX.icon("face", 18)}</span><span class="pw-name">我的小人</span><span class="pw-sub">ME</span><span class="pw-seam"></span></div>` +
      `<form class="rename"><input class="inp" maxlength="12" placeholder="路人" aria-label="名字" value="${esc(myName)}" />` +
      `<button class="pb sage sq" aria-label="改名">${PX.icon("check", 12)}</button></form>` +
      EMOTES.map((e, i) => `<button data-e="${i}">${esc(e)}</button>`).join("") +
      `<button data-e="look" >换装</button>` +
      `<button data-e="draw" >画自己</button>`;
    const form = emotesEl.querySelector(".rename");
    form.onsubmit = (ev) => {
      ev.preventDefault();
      if (setName(form.querySelector("input").value)) tone([659, 988], 0.05);
      form.querySelector("input").blur();
    };
    emotesEl.onclick = (ev) => {
      const b = ev.target.closest("button[data-e]");
      if (!b) return;
      if (b.dataset.e === "draw") {
        openCharEditor();
        return;
      }
      if (b.dataset.e === "look") {
        // a new random outfit, which also takes off a drawn character
        myLook = [rand(8), rand(8), rand(4)];
        store.set("fs_look", myLook);
        setSprite("");
        const a = myAvatar();
        if (a) a.look = myLook;
        send({ type: "profile", look: myLook, sprite: "" });
        tone([523, 784], 0.05);
        return;
      }
      const i = Number(b.dataset.e);
      showBubble(myAvatar(), i);
      send({ type: "emote", e: i });
      closeEmotes();
    };
    placePanel(emotesEl, cx, cy);
  }

  function showBubble(a, i) {
    if (!a || !EMOTES[i]) return;
    a.bubble = EMOTES[i];
    a.bubbleUntil = performance.now() + 3500;
  }

  // ---------- what visitors may add (the owner decides) ----------
  const KINDS = ["flower", "jelly", "furniture"];
  const KIND_NAMES = { flower: "花", jelly: "水母", furniture: "家具" };

  // what the owner saved; the owner themself can always add anything
  function savedRule(kind) {
    const r = shop.config && shop.config[kind];
    return r || { on: true, draw: true, only: null };
  }
  function ruleOf(kind) {
    return me && me.isOwner ? { on: true, draw: true, only: null } : savedRule(kind);
  }
  function presetsOf(kind) {
    const r = ruleOf(kind);
    return templates.filter((t) => (t.kind || "flower") === kind && (!r.only || r.only.includes(t.key)));
  }
  function addableKinds() {
    return KINDS.filter((k) => ruleOf(k).on && (ruleOf(k).draw || presetsOf(k).length));
  }

  // ---------- add-something editors: 种花 (flowers, jellyfish) and 装饰 (furniture) ----------
  // Two windows with their own button, title and wording; the board, palette, presets and placing are shared.
  const GROUPS = {
    plant: { kinds: ["flower"], btn: "#b-plant", icon: "plant", tone: "t-sage", title: "种点什么", sub: "PLANT", place: "放进花铺", note: "字条" },
    // opened from a jellyfish tank: pick or draw a jellyfish and name it; it goes straight into that tank
    adopt: { kinds: ["jelly"], btn: "#b-decor", icon: "jelly", tone: "", title: "认养水母", sub: "ADOPT", place: "认养进这个缸", note: "给水母起个名字" },
    decor: { kinds: ["furniture"], btn: "#b-decor", icon: "decor", tone: "t-sun", title: "摆点装饰", sub: "DECOR", place: "摆进花铺", note: "给它起个名字" },
  };
  const groupOf = (kind) => (GROUPS.decor.kinds.includes(kind) ? "decor" : "plant"); // what is placed by hand
  const addableIn = (group) => addableKinds().filter((k) => GROUPS[group].kinds.includes(k));
  const lastPlantKind = store.get("fs_kind", "flower");
  const ed = { group: "plant", kind: GROUPS.plant.kinds.includes(lastPlantKind) ? lastPlantKind : "flower", art: null, color: 3, pot: 0, drawing: false, erase: false, preset: null, deco: null, season: null };

  function openEditor(group = ed.group) {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    const kinds = addableIn(group);
    if (!kinds.length) return;
    const G = GROUPS[group];
    if (group !== ed.group || !kinds.includes(ed.kind)) {
      const remembered = group === "plant" ? store.get("fs_kind", "flower") : "furniture";
      ed.kind = kinds.includes(remembered) ? remembered : kinds[0];
    }
    ed.group = group;
    const kind = ed.kind;
    const draw = ruleOf(kind).draw;
    const presets = presetsOf(kind);
    const artKey = kind === "flower" ? "fs_art" : "fs_art_" + kind;
    const last = store.get(artKey, null);
    const artPresets = presets.filter((t) => !t.fixture);
    const lastOk = validDrawing(last, ART_LEN) && (draw || artPresets.some((t) => t.art === last));
    const seasonal = kind === "flower" ? artPresets.filter((t) => t.season === nowSeason()) : artPresets;
    const choices = seasonal.length ? seasonal : artPresets;
    const savedCard = artPresets.find((t) => t.art === last);
    // Open the current pack first; a saved custom drawing retains its own season tag.
    const savedCustom = kind === "flower" && lastOk && !savedCard;
    const start = kind === "flower" ? savedCustom ? last : (choices[0] || { art: "0".repeat(ART_LEN) }).art
      : lastOk ? last : (choices[rand(choices.length)] || { art: "0".repeat(ART_LEN) }).art;
    ed.art = start.slice(0, ART_LEN).split("");
    ed.palette = drawingPalette(start, ART_LEN, PAL);
    ed.sourceKey = null;
    ed.bitmap = null;
    const savedKey = kind === "furniture" && draw && paintedFixtureKey(last);
    if (savedKey && presets.some((t) => t.key === savedKey)) {
      try {
        ed.bitmap = decodeFixture(last, savedKey);
        ed.sourceKey = savedKey;
      } catch { /* ignore a damaged local draft */ }
    }
    ed.deco = !lastOk && !artPresets.length && !draw && presets[0] ? presets[0].key : null;
    ed.preset = ed.deco || (artPresets.find((t) => t.art === start) || {}).key || null;
    if (ed.bitmap) ed.preset = null;
    const rows = kind === "flower" ? ART_H + 7 : ART_H;
    editor.innerHTML = `
      <div class="pw-title ${G.tone}"><span class="pw-badge">${PX.icon(G.icon, 18)}</span><span class="pw-name">${G.title}</span><span class="pw-sub">${G.sub}</span><span class="pw-seam"></span><span class="pw-keys"><button class="pw-key" id="ed-x" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
      ${kinds.length > 1 ? `<div class="ed-kinds">${kinds.map((k) =>
        `<button class="tog ${k === kind ? "on" : ""}" data-k="${k}">${KIND_NAMES[k]}</button>`).join("")}</div>` : ""}
      <div class="ed-tpl" id="ed-tpl"></div>
      <div class="ed-main">
        <canvas id="ed-grid" class="${draw ? "" : "fixed"}" width="176" height="${rows * 16}"></canvas>
        <div class="ed-side">
          ${draw ? `<div class="ed-pal" id="ed-pal"></div><label class="ed-custom" title="修改选中的颜色，同色像素会一起变化">自选颜色<input type="color" id="ed-custom" aria-label="修改当前颜色" /></label>` : ""}
          ${kind === "flower" ? `<div class="ed-pots" id="ed-pots"></div>
            <fieldset class="season-tags"><legend>花期</legend>${SEASONS.map((se) =>
              `<button type="button" class="tog" data-tag="${se}" aria-pressed="false">${SEASON_NAMES[se]}</button>`).join("")}</fieldset>` : ""}
          <div class="ed-fields">
            <input class="inp" id="ed-name" maxlength="12" placeholder="署名" value="${esc(myName)}" />
            <input class="inp" id="ed-note" maxlength="24" placeholder="${G.note}" />
          </div>
        </div>
      </div>
      <div class="row">
        <button class="cta light" id="ed-cancel" aria-label="关闭">×</button>
        <button class="cta grow" id="ed-place">${G.place}</button>
      </div>`;

    // adopting goes back to the tank it came from
    const leave = () => { if (group === "adopt") { const t = shop.plants.find((q) => q.id === ed.tank); if (t) { openTank(t); return; } } closeEditor(); };
    editor.querySelector("#ed-x").onclick = leave;
    if (group === "adopt") {
      const who = editor.querySelector("#ed-name");
      if (who) who.hidden = true; // the keeper is whoever adopts; the one field is the jellyfish's name
      const nm = editor.querySelector("#ed-note");
      if (nm) nm.maxLength = 12;
    }
    editor.querySelectorAll("[data-k]").forEach((b) => {
      b.onclick = () => { ed.kind = b.dataset.k; if (group === "plant") store.set("fs_kind", ed.kind); openEditor(group); };
    });

    const tpl = editor.querySelector("#ed-tpl");
    const blank = { key: "", art: "0".repeat(ART_LEN) };
    const cards = kind === "flower";
    const markSel = () => {
      tpl.querySelectorAll("button[data-key]").forEach((x) => x.classList.toggle("sel",
        x.dataset.fx ? x.dataset.key === ed.deco : (cards || !draw) && !ed.deco && x.dataset.key === (ed.preset || "")));
      if (cards) tpl.querySelectorAll(".card").forEach((x) => x.setAttribute("aria-pressed", String(x.classList.contains("sel"))));
      if (cards) captionDeck();
    };
    // flowers: a collectible card set, one pack per season; the current season's pack opens first
    const allFlowers = templates.filter((t) => t.kind === "flower" && !t.fixture);
    const allowed = new Set(artPresets.map((t) => t.key));
    const captionDeck = () => {
      const cap = tpl.querySelector(".deck-cap");
      const t = allFlowers.find((t) => t.key === ed.preset);
      const season = t ? t.season : ed.season;
      const where = season && season !== nowSeason() ? ` · ${greenhouseHint()}` : " · 当季免费，可种在任意房间";
      cap.textContent = t ? `${t.name} · ${t.lang || ""}${where}` : `自绘花 · ${SEASON_NAMES[ed.season]}季${where}`;
      const place = editor.querySelector("#ed-place");
      const locked = !!season && !canPlantSeason(season);
      if (place) { place.disabled = locked; place.textContent = locked ? `先买${SEASON_NAMES[season]}季种子` : "放进花铺"; }
      editor.querySelectorAll("[data-tag]").forEach((b) => {
        const selected = b.dataset.tag === season;
        b.classList.toggle("on", selected);
        b.setAttribute("aria-pressed", String(selected));
        b.disabled = !!t; // preset seasons are fixed; custom flowers choose their tag here
        b.classList.toggle("locked", !canPlantSeason(b.dataset.tag));
      });
    };
    const renderDeck = () => {
      const got = store.get("fs_cards", {});
      const pack = allFlowers.filter((t) => t.season === ed.season);
      tpl.innerHTML = `
        <div class="deck-head">
          <div class="deck-tabs">${SEASONS.map((se) => `<button class="tog ${se === ed.season ? "on" : ""} ${se === nowSeason() ? "now" : ""}"
            data-season="${se}" title="${se === nowSeason() ? "当季" : "温室"}">${SEASON_NAMES[se]}</button>`).join("")}</div>
          <span class="muted">收集 ${allFlowers.filter((t) => got[t.key]).length}/${allFlowers.length}</span>
        </div>
        <div class="deck-season muted">${SEASON_NAMES[nowSeason()]}季小花免费送${greenhouseFloor() ? " · 顶楼温室可种四季花" : " · 未开设温室"}</div>
        ${canPlantSeason(ed.season) ? "" : `<div class="deck-lock">
          <span class="dl-ico">${PX.icon("key", 12)}</span>
          <span class="dl-txt">${SEASON_NAMES[ed.season]}季花不是当季的，要${greenhouseOpenForMe() ? "" : "先解锁温室，再"}买${SEASON_NAMES[ed.season]}季种子包，种在温室里。${greenhouseOpenForMe() ? "" : "<br>在柜台任意消费一次，温室就开放啦。"}</span>
          <button class="tog on" id="ed-buy-seeds">买${SEASON_NAMES[ed.season]}季种子 · 免费</button>
        </div>`}
        <div class="deck ${canPlantSeason(ed.season) ? "" : "locked"}"></div>
        <div class="deck-cap muted"></div>`;
      const deck = tpl.querySelector(".deck");
      for (const t of draw ? [...pack, blank] : pack) {
        const b = document.createElement("button");
        b.dataset.key = t.key;
        if (!t.key) {
          b.className = "card back";
          b.title = "自己画";
          b.innerHTML = `<span class="c-name">自己画</span><span class="c-art"><b>+</b></span><span class="c-foot"></span>`;
        } else {
          const no = String(allFlowers.indexOf(t) + 1).padStart(2, "0");
          b.className = `card r${t.rare || 1}`;
          b.title = !allowed.has(t.key) ? `${t.name}（店主没开放）` : canPlantSeason(t.season) ? t.name : `${t.name}（要${SEASON_NAMES[t.season]}季种子）`;
          b.disabled = !allowed.has(t.key);
          b.innerHTML = `<span class="c-name">${esc(t.name)}</span><span class="c-art"></span>
            <span class="c-foot"><span>${no}</span><span class="c-pips">${"<i></i>".repeat(t.rare || 1)}</span></span>
            ${got[t.key] ? `<span class="c-got">×${got[t.key]}</span>` : ""}`;
          b.querySelector(".c-art").appendChild(miniCanvas(t.art, ed.pot, "bloom", "flower"));
        }
        b.onclick = () => {
          ed.art = t.art.split("");
          ed.preset = t.key || null;
          markSel();
          renderGrid();
        };
        deck.appendChild(b);
      }
      const buy = tpl.querySelector("#ed-buy-seeds");
      if (buy) buy.onclick = () => { buy.disabled = true; send({ type: "buy", item: "seeds:" + ed.season }); };
      onPerks = () => { if (editor.dataset.for === "add" && editor.classList.contains("open")) { renderDeck(); renderGrid(); } };
      tpl.querySelectorAll("[data-season]").forEach((b) => {
        b.classList.toggle("locked", !canPlantSeason(b.dataset.season));
        b.onclick = () => {
          ed.season = b.dataset.season;
          // switching packs picks that pack's first card you may plant
          const first = allFlowers.find((t) => t.season === ed.season && allowed.has(t.key));
          ed.art = first ? first.art.split("") : blank.art.split("");
          ed.preset = first ? first.key : null;
          renderDeck();
          renderGrid();
        };
      });
      markSel();
    };
    if (cards) {
      tpl.className = "ed-cards";
      const startCard = allFlowers.find((t) => t.key === ed.preset);
      const savedSeason = savedCustom && store.get("fs_art_season", null);
      ed.season = startCard ? startCard.season : SEASONS.includes(savedSeason) ? savedSeason : nowSeason();
      editor.querySelectorAll("[data-tag]").forEach((b) => {
        b.onclick = () => { ed.season = b.dataset.tag; renderDeck(); };
      });
      renderDeck();
    }
    for (const t of cards ? [] : draw ? [...artPresets, blank, ...presets.filter((t) => t.fixture)] : presets) {
      const b = document.createElement("button");
      b.title = t.name || "";
      b.dataset.key = t.key;
      if (t.fixture) {
        b.dataset.fx = "1";
        b.className = "fx";
        b.appendChild(fixtureCanvas(t.key, 44, 44));
      } else {
        b.appendChild(miniCanvas(t.art, ed.pot, "bloom", kind));
      }
      b.onclick = () => {
        if (t.fixture) {
          ed.deco = t.key;
          ed.sourceKey = t.key;
          ed.bitmap = b.querySelector("canvas").cloneNode();
          ed.bitmap.getContext("2d").drawImage(b.querySelector("canvas"), 0, 0);
        } else {
          ed.deco = null;
          ed.bitmap = null;
          ed.sourceKey = null;
          ed.art = t.art.split("");
          ed.palette = PAL.slice();
          if (pal) pal.querySelectorAll("button").forEach((b, i) => { if (i) b.style.background = ed.palette[i]; });
          const custom = editor.querySelector("#ed-custom");
          if (custom) custom.value = ed.palette[ed.color || 1];
        }
        ed.preset = t.key || null;
        markSel();
        renderGrid();
      };
      tpl.appendChild(b);
    }
    markSel();

    const pal = editor.querySelector("#ed-pal");
    for (let i = 0; pal && i < 16; i++) {
      const b = document.createElement("button");
      if (i === 0) b.className = "erase";
      else b.style.background = ed.palette[i];
      b.setAttribute("aria-label", i === 0 ? "橡皮" : "颜色 " + i);
      if (i === ed.color) b.classList.add("sel");
      b.onclick = () => {
        ed.color = i;
        if (i) editor.querySelector("#ed-custom").value = ed.palette[i];
        pal.querySelectorAll("button").forEach((x) => x.classList.remove("sel"));
        b.classList.add("sel");
      };
      pal.appendChild(b);
    }
    const custom = editor.querySelector("#ed-custom");
    if (custom) {
      custom.value = ed.palette[ed.color || 1];
      custom.oninput = () => {
        if (!ed.color) ed.color = 1;
        if (ed.bitmap && custom.value !== ed.palette[ed.color]) {
          const ctx = ed.bitmap.getContext("2d");
          const image = ctx.getImageData(0, 0, ed.bitmap.width, ed.bitmap.height);
          const before = parseInt(ed.palette[ed.color].slice(1), 16);
          const after = parseInt(custom.value.slice(1), 16);
          const data = image.data;
          let changed = false;
          for (let i = 0; i < data.length; i += 4) {
            if (!data[i + 3] || (data[i] << 16 | data[i + 1] << 8 | data[i + 2]) !== before) continue;
            data[i] = after >> 16;
            data[i + 1] = (after >> 8) & 255;
            data[i + 2] = after & 255;
            changed = true;
          }
          if (changed) {
            ctx.putImageData(image, 0, 0);
            ed.deco = ed.preset = null;
            markSel();
          }
        }
        ed.palette[ed.color] = custom.value;
        pal.querySelectorAll("button").forEach((b, i) => { b.classList.toggle("sel", i === ed.color); if (i) b.style.background = ed.palette[i]; });
        renderGrid();
      };
    }

    const pots = editor.querySelector("#ed-pots");
    if (pots) POTS.forEach((_, i) => {
      const b = document.createElement("button");
      const c = document.createElement("canvas");
      c.width = 11;
      c.height = 8;
      drawPot(c.getContext("2d"), 5, 8, i);
      b.appendChild(c);
      b.setAttribute("aria-label", "花盆 " + (i + 1));
      if (i === ed.pot) b.classList.add("sel");
      b.onclick = () => {
        ed.pot = i;
        pots.querySelectorAll("button").forEach((x) => x.classList.remove("sel"));
        b.classList.add("sel");
        renderGrid();
      };
      pots.appendChild(b);
    });

    const grid = editor.querySelector("#ed-grid");
    const paint = (e) => {
      const r = grid.getBoundingClientRect();
      if (ed.bitmap) {
        const { cell, left, top } = fixtureGeometry(grid, ed.bitmap);
        const localX = (e.clientX - r.left) * grid.offsetWidth / r.width - grid.clientLeft;
        const localY = (e.clientY - r.top) * grid.offsetHeight / r.height - grid.clientTop;
        const x = Math.floor((localX * grid.width / grid.clientWidth - left) / cell);
        const y = Math.floor((localY * grid.height / grid.clientHeight - top) / cell);
        if (x < 0 || y < 0 || x >= ed.bitmap.width || y >= ed.bitmap.height) return;
        const ctx = ed.bitmap.getContext("2d");
        const [red, green, blue, alpha] = ctx.getImageData(x, y, 1, 1).data;
        if (ed.erase || !ed.color) {
          if (!alpha) return;
          ctx.clearRect(x, y, 1, 1);
        } else {
          const rgb = parseInt(ed.palette[ed.color].slice(1), 16);
          if (alpha === 255 && (red << 16 | green << 8 | blue) === rgb) return;
          ctx.fillStyle = ed.palette[ed.color];
          ctx.fillRect(x, y, 1, 1);
        }
        ed.deco = null;
        ed.preset = null;
        markSel();
        renderGrid();
        return;
      }
      const c = Math.floor(((e.clientX - r.left) / r.width) * ART_W);
      const row = Math.floor(((e.clientY - r.top) / r.height) * rows);
      if (c < 0 || c >= ART_W || row < 0 || row >= ART_H) return;
      const v = (ed.erase ? 0 : ed.color).toString(16);
      if (cards && ed.preset) { ed.preset = null; markSel(); } // drawn over: now it's your own flower
      if (ed.art[row * ART_W + c] !== v) {
        ed.art[row * ART_W + c] = v;
        renderGrid();
      }
    };
    if (draw) {
      grid.addEventListener("pointerdown", (e) => {
        ed.drawing = true;
        ed.erase = e.button === 2;
        grid.setPointerCapture(e.pointerId);
        paint(e);
      });
      grid.addEventListener("pointermove", (e) => { if (ed.drawing) paint(e); });
      grid.addEventListener("pointerup", () => { ed.drawing = false; });
    }
    grid.addEventListener("contextmenu", (e) => e.preventDefault());

    editor.querySelector("#ed-cancel").onclick = leave;
    editor.querySelector("#ed-place").onclick = () => {
      if (ed.deco) {
        const note = editor.querySelector("#ed-note").value.trim();
        setName(editor.querySelector("#ed-name").value.trim());
        const deco = ed.deco;
        closeEditor();
        startPlacing({ kind: "plant", itemKind: "furniture", deco, art: "", pot: 0, note });
        return;
      }
      let art, filled;
      if (ed.bitmap) {
        const pixels = ed.bitmap.getContext("2d").getImageData(0, 0, ed.bitmap.width, ed.bitmap.height).data;
        filled = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) filled++;
        art = ed.sourceKey + ":" + btoa(String.fromCharCode(...pixels));
      } else {
        art = encodeDrawing(ed.art, ed.palette, PAL);
        filled = ed.art.filter((v) => v !== "0").length;
      }
      const wantSeason = kind === "flower" ? (allFlowers.find((t) => t.art === art) || {}).season || ed.season : "";
      if (kind === "flower" && !canPlantSeason(wantSeason)) return; // the button already says what is missing
      if (filled < 3) {
        grid.classList.remove("shake");
        void grid.offsetWidth;
        grid.classList.add("shake");
        return;
      }
      if (group === "adopt") {
        // straight into the tank; the server checks the room and the owner's rules
        store.set(artKey, art);
        send({ type: "jelly", op: "adopt", tank: ed.tank, art, name: editor.querySelector("#ed-note").value.trim() });
        leave();
        return;
      }
      const name = editor.querySelector("#ed-name").value.trim();
      const note = editor.querySelector("#ed-note").value.trim();
      setName(name);
      if (kind === "flower") lastArt = art;
      store.set(artKey, art);
      closeEditor();
      const season = kind === "flower" ? (allFlowers.find((t) => t.art === art) || {}).season || ed.season : "";
      if (kind === "flower") store.set("fs_art_season", season);
      startPlacing({ kind: "plant", itemKind: kind, art, pot: kind === "flower" ? ed.pot : 0, note, season });
    };

    // the drawing grid shrinks on small screens, one whole pixel per cell at a time
    const z = uiZoom(editor);
    const cell = Math.max(6, Math.min(16, Math.floor((window.innerHeight / z - (kind === "flower" ? 250 : 170)) / rows),
      Math.floor((window.innerWidth / z - 160) / ART_W)));
    grid.style.width = ART_W * cell + "px";
    grid.style.height = rows * cell + "px";

    editor.classList.add("open");
    editor.dataset.for = "add";
    editor.style.maxWidth = Math.floor((window.innerWidth - 20) / z) + "px";
    editor.style.maxHeight = Math.floor((window.innerHeight - 20) / z) + "px";
    editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth * z) / 2)) + "px";
    editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight * z) / 2)) + "px";
    renderGrid();
  }

  // ---------- the counter: drinks (each comes with a charm) and seed packs for other seasons ----------
  let cafeTab = "coffee";
  let cafeNote = "";
  const cafeQty = {}; // item key -> how many to take at once
  function openCafe() {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    if (!menu) { showNotice("柜台还在准备，请稍等"); return; }
    const wasOpen = editor.classList.contains("open") && editor.dataset.for === "cafe";
    if (!wasOpen) cafeNote = "";
    // the counter sells and unlocks; the charms you own are shown and hung on your feed profile
    const tabs = [...menu.cats, ...(menu.items && menu.items.length ? [{ key: "items", name: "水母用品" }] : []), { key: "seeds", name: "种子" }];
    if (!tabs.some((t) => t.key === cafeTab)) cafeTab = tabs[0].key;
    const flowersOf = (se) => templates.filter((t) => t.kind === "flower" && !t.fixture && t.season === se);
    let items = "";
    if (cafeTab === "items") {
      // consumables go into the bag, several at a time (src/items.ts); like everything here they are free for now
      items = menu.items.map((it) => {
        const n = cafeQty[it.key] || 1;
        const have = (myPerks.items || {})[it.key] || 0;
        return `<div class="cafe-item item" data-it="${it.key}"><span class="ci-art"></span>
          <span class="ci-name">${esc(it.name)} <span class="muted">背包里 ×${have}</span></span>
          <span class="ci-desc muted">${esc(it.desc)}</span>
          <span class="ci-qty" role="group" aria-label="数量"><button class="tog" data-q="-1" aria-label="少一份" ${n <= 1 ? "disabled" : ""}>−</button><output>${n}</output><button class="tog" data-q="1" aria-label="多一份" ${n >= it.buyMax ? "disabled" : ""}>+</button></span>
          <button class="cta ci-buy" data-buyit="${it.key}"><s>${it.price * n} 花币</s> 领取 ${n} 份</button></div>`;
      }).join("");
    } else if (cafeTab === "seeds") {
      items = SEASONS.map((se) => {
        const now = se === nowSeason();
        const own = myPerks.seeds.includes(se);
        return `<div class="cafe-item seed" data-se="${se}"><span class="ci-art"></span>
          <span class="ci-name">${SEASON_NAMES[se]}季种子包</span>
          <span class="ci-desc muted">${now ? "当季的小花，柜台免费送" : `${flowersOf(se).length} 种${SEASON_NAMES[se]}季花 · 种在温室`}</span>
          ${now ? `<span class="ci-tag">当季免费</span>` : own ? `<span class="ci-tag got">已拥有</span>`
            : `<button class="cta ci-buy" data-buy="seeds:${se}"><s>${menu.seedPrice} 花币</s> 免费</button>`}</div>`;
      }).join("");
    } else {
      items = menu.drinks.filter((d) => d.cat === cafeTab).map((d) => {
        return `<div class="cafe-item" data-d="${d.key}"><span class="ci-art"></span>
          <span class="ci-name">${esc(d.name)}</span>
          <span class="ci-desc muted">${esc(d.desc)}</span>
          <span class="ci-tag">送挂件</span>
          <button class="cta ci-buy" data-buy="drink:${d.key}"><s>${d.price} 花币</s> 免费</button></div>`;
      }).join("");
    }
    const gh = !greenhouseFloor() ? `${PX.icon("warn", 12)}店主暂时没开设温室`
      : greenhouseOpenForMe() ? `${PX.icon("check", 12)}顶楼温室已为你开放` : `${PX.icon("key", 12)}温室未开放 · 在柜台任意消费一次即可解锁`;
    const badge = charmUrl("latte");
    editor.innerHTML = `
      <div class="pw-title t-sun"><span class="pw-badge">${badge ? `<img src="${badge}" alt="" style="width:18px;image-rendering:pixelated" />` : PX.icon("face", 18)}</span><span class="pw-name">花铺柜台</span><span class="pw-sub">CAFÉ</span><span class="pw-seam"></span><span class="pw-keys"><button class="pw-key" id="cafe-x" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
      <div class="ed-kinds cafe-tabs" role="tablist">${tabs.map((t) => `<button class="tog ${t.key === cafeTab ? "on" : ""}" role="tab" aria-selected="${t.key === cafeTab}" data-tab="${t.key}">${t.name}</button>`).join("")}</div>
      <div class="cafe-sub muted">${cafeTab === "seeds" ? "其他季节的花要用种子包，种在温室里" : cafeTab === "items" ? "开业试营业，全部免费 · 领到的东西放进背包，在水母缸里点一只水母就能喂" : "开业试营业，全部免费 · 每买一杯送一个饮品挂件，挂在你的动态主页和名牌上"}</div>
      <div class="cafe-list">${items}</div>
      <div class="cafe-note" aria-live="polite">${cafeNote}</div>
      <div class="cafe-foot"><span class="cafe-gh ${greenhouseOpenForMe() ? "open" : ""}">${gh}</span></div>`;
    editor.querySelectorAll(".cafe-item[data-d]").forEach((el) => {
      el.querySelector(".ci-art").appendChild(charmCanvas(menu.drinks.find((d) => d.key === el.dataset.d).art, 3));
    });
    editor.querySelectorAll(".cafe-item[data-it]").forEach((el) => {
      const it = menu.items.find((x) => x.key === el.dataset.it);
      el.querySelector(".ci-art").appendChild(charmCanvas(it.art, 3));
      el.querySelectorAll("[data-q]").forEach((b) => {
        b.onclick = () => { cafeQty[it.key] = Math.max(1, Math.min(it.buyMax, (cafeQty[it.key] || 1) + Number(b.dataset.q))); openCafe(); };
      });
    });
    editor.querySelectorAll("[data-buyit]").forEach((b) => {
      b.onclick = () => {
        b.disabled = true;
        send({ type: "buy", item: `item:${b.dataset.buyit}`, qty: cafeQty[b.dataset.buyit] || 1, req: newReq() });
      };
    });
    editor.querySelectorAll(".cafe-item.seed").forEach((el) => {
      const t = flowersOf(el.dataset.se)[0];
      if (t) el.querySelector(".ci-art").appendChild(miniCanvas(t.art, 0, "bloom", "flower"));
    });
    editor.querySelector("#cafe-x").onclick = closeEditor;
    editor.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => { cafeTab = b.dataset.tab; cafeNote = ""; openCafe(); }; });
    editor.querySelectorAll("[data-buy]").forEach((b) => {
      b.onclick = () => { b.disabled = true; send({ type: "buy", item: b.dataset.buy }); };
    });
    onPerks = (m) => {
      if (editor.dataset.for !== "cafe" || !editor.classList.contains("open")) return;
      openCafe();
      // the drink you just bought gives a little hop
      if (m && m.bought && m.bought.kind === "drink") editor.querySelector(`[data-d="${m.bought.key}"] .ci-art`)?.classList.add("drop");
      if (m && m.bought && m.bought.kind === "item") editor.querySelector(`[data-it="${m.bought.key}"] .ci-art`)?.classList.add("drop");
    };
    const z = uiZoom(editor);
    editor.classList.add("open");
    editor.dataset.for = "cafe";
    editor.style.maxWidth = Math.floor((window.innerWidth - 20) / z) + "px";
    editor.style.maxHeight = Math.floor((window.innerHeight - 20) / z) + "px";
    if (!wasOpen) {
      editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth * z) / 2)) + "px";
      editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight * z) / 2)) + "px";
    }
  }

  // the server confirmed a purchase: a little fanfare at the counter
  function celebratePurchase(b, greenhouseNow) {
    const c = shop.plants.find((q) => q.deco === "counter");
    if (c) burst(c.x, c.y - 30, b.kind === "drink" ? ["#fff6e0", "#8a5a34", "#ff9fb6"] : ["#94c96f", "#ffcf4a", "#ffffff"], 10, 0.8, 0.8, 0.04);
    tone([659, 880, 1175], 0.05);
    const d = b.kind === "drink" && menu && menu.drinks.find((x) => x.key === b.key);
    const it = b.kind === "item" && menu && (menu.items || []).find((x) => x.key === b.key);
    if (it) {
      sayMine(`领到${it.name} ×${b.qty}`);
      cafeNote = `<span>${esc(it.name)} ×${b.qty} 放进背包啦，现在一共 ×${(myPerks.items || {})[it.key] || 0}。打开水母缸，点一只水母就能喂。${greenhouseNow ? "<b>温室开放啦！</b>顶楼温室现在可以种四季花了。" : ""}</span>`;
      if (greenhouseNow && !(editor.dataset.for === "cafe" && editor.classList.contains("open"))) showNotice("温室开放啦！顶楼温室现在可以种四季花了。");
      return;
    }
    sayMine(d ? `买到${d.name}啦` : `买到${SEASON_NAMES[b.key]}季种子`);
    const gh = greenhouseNow ? "温室开放啦！顶楼温室现在可以种四季花了。" : "";
    const ghHtml = gh && "<b>温室开放啦！</b>顶楼温室现在可以种四季花了。";
    const pic = d && charmUrl(d.key);
    cafeNote = d
      ? `${pic ? `<span class="cn-charm"><img src="${pic}" alt="" /></span>` : ""}<span>得到「${esc(d.name)}」挂件${b.first && myPerks.shown.includes(d.key) ? "，已经挂到你的动态主页和名牌上" : `，现在有 ×${myPerks.charms[d.key]} 个`}。${ghHtml}</span>`
      : `<span>${SEASON_NAMES[b.key]}季种子包到手，去种花面板的「${SEASON_NAMES[b.key]}」卡包里挑一张吧。${ghHtml}</span>`;
    if (greenhouseNow && !(editor.dataset.for === "cafe" && editor.classList.contains("open"))) showNotice(gh);
  }

  // ---------- the bag: everything I own, one slot per kind of thing with how many ----------
  // Built from what the server says I have (myPerks): consumables from the inventory (src/items.ts), drink charms
  // and seed packs from perks. Charms are worn from 编辑资料; the bag only shows them.
  function bagGroups() {
    const items = myPerks.items || {};
    const groups = [];
    const things = (menu && menu.items || []).filter((it) => items[it.key] > 0)
      .map((it) => ({ key: it.key, name: it.name, qty: items[it.key], art: () => charmCanvas(it.art, 2), note: it.desc }));
    groups.push({ key: "items", name: "道具", list: things, empty: "还没有道具 · 柜台的「水母用品」可以领水母营养液" });
    const charms = (menu ? menu.drinks : []).filter((d) => myPerks.charms[d.key] > 0)
      .map((d) => ({ key: d.key, name: d.name, qty: myPerks.charms[d.key], art: () => charmCanvas([...menu.ring, ...d.art], 2), worn: myPerks.shown.includes(d.key) }));
    groups.push({ key: "charms", name: "挂件", list: charms, empty: "还没有挂件 · 在柜台买一杯饮品就送一个", tip: "挂件在「编辑资料」里佩戴" });
    const flowersOf = (se) => templates.filter((t) => t.kind === "flower" && !t.fixture && t.season === se);
    const seeds = SEASONS.filter((se) => myPerks.seeds.includes(se))
      .map((se) => ({ key: se, name: `${SEASON_NAMES[se]}季种子包`, qty: 1, art: () => { const t = flowersOf(se)[0]; return t ? miniCanvas(t.art, 0, "bloom", "flower") : document.createElement("span"); } }));
    if (seeds.length) groups.push({ key: "seeds", name: "种子包", list: seeds });
    return groups;
  }
  let bagSig = "";
  function refreshBag() {
    if (editor.dataset.for !== "bag" || !editor.classList.contains("open")) return;
    openBag();
  }
  function openBag() {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    if (!menu) { showNotice("背包还在整理，请稍等"); return; }
    const wasOpen = editor.classList.contains("open") && editor.dataset.for === "bag";
    const groups = bagGroups();
    const sig = JSON.stringify([myPerks.items, myPerks.charms, myPerks.shown, myPerks.seeds]);
    if (wasOpen && sig === bagSig) return;
    bagSig = sig;
    editor.innerHTML = `
      <div class="pw-title t-sun"><span class="pw-badge">${PX.icon("bag", 18)}</span><span class="pw-name">背包</span><span class="pw-sub">BAG</span><span class="pw-seam"></span><span class="pw-keys"><button class="pw-key" id="bag-x" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
      ${groups.map((gr) => `<section class="bag-sec" data-g="${gr.key}">
        <div class="bag-h"><span>${gr.name}</span>${gr.tip ? `<span class="muted">${gr.tip}</span>` : ""}</div>
        ${gr.list.length ? `<div class="bag-grid">${gr.list.map((it, i) => `<div class="bag-slot" data-i="${i}" title="${esc(it.note || it.name)}">
            <span class="bs-art"></span><span class="bs-name">${esc(it.name)}</span><span class="bs-n">×${it.qty}</span>${it.worn ? `<span class="bs-tag">挂着</span>` : ""}</div>`).join("")}</div>`
          : `<div class="bag-empty muted">${gr.empty}</div>`}
      </section>`).join("")}
      <div class="row"><button class="cta light" id="bag-profile">编辑资料</button><button class="cta grow" id="bag-cafe">去柜台</button></div>`;
    for (const gr of groups) {
      editor.querySelectorAll(`.bag-sec[data-g="${gr.key}"] .bag-slot`).forEach((el) => el.querySelector(".bs-art").appendChild(gr.list[Number(el.dataset.i)].art()));
    }
    editor.querySelector("#bag-x").onclick = closeEditor;
    editor.querySelector("#bag-cafe").onclick = () => { cafeTab = "items"; openCafe(); };
    editor.querySelector("#bag-profile").onclick = () => { closeEditor(); window.FlowerFeed?.editProfile?.("charms"); };
    const z = uiZoom(editor);
    editor.classList.add("open");
    editor.dataset.for = "bag";
    editor.style.maxWidth = Math.floor((window.innerWidth - 20) / z) + "px";
    editor.style.maxHeight = Math.floor((window.innerHeight - 20) / z) + "px";
    if (!wasOpen) {
      editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth * z) / 2)) + "px";
      editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight * z) / 2)) + "px";
    }
  }

  function renderGrants(list) {
    const box = editor.querySelector(".own-gh-list");
    if (!box || editor.dataset.for !== "owner") return;
    const others = list.filter((v) => !me || v.sid !== me.sid);
    box.innerHTML = others.length ? others.map((v) => `<button class="tog ${v.granted ? "on" : ""}" data-gh="${esc(v.sid)}" ${v.owner ? "disabled" : ""}
      title="${v.owner ? "店主" : v.bought ? "已在柜台消费过，温室本来就开放" : v.granted ? "点一下收回" : "点一下放进温室"}">${esc(v.name)}${v.bought ? " ·已消费" : ""}</button>`).join("")
      : `<span class="muted">现在店里没有别的访客</span>`;
    box.querySelectorAll("[data-gh]").forEach((b) => {
      b.onclick = () => { send({ type: "grant", sid: b.dataset.gh, on: !b.classList.contains("on") }); tone([784], 0.04); };
    });
  }

  // ---------- jellyfish tanks: who lives in each tank, and the window that shows them ----------
  // Tanks are furniture (deco "tank"); state.jellies lists every jellyfish with the tank it lives in (0 = still
  // waiting for its keeper to choose one) and state.tanks each tank's capacity. See src/jellies.ts.
  const myKeeper = () => (me && me.owner ? me.owner.slice(-6) : "");
  const jelliesIn = (tankId) => (shop.jellies || []).filter((j) => j.tank === tankId);
  const tankCap = (tankId) => (shop.tanks && shop.tanks[tankId]) || 4;
  // a keeper manages their own; the shop's own jellyfish (no keeper) are the shop owner's
  const isMyJelly = (j) => (j.keeper ? !!myKeeper() && j.keeper === myKeeper() : !!(me && me.isOwner));
  const speciesName = (j) => (j.species === "custom" ? "手绘水母" : (templates.find((t) => t.key === j.species) || {}).name || "水母");
  const tankWhere = (t) => { const f = storyOf(t.y) + 1; return f === greenhouseFloor() ? "顶楼温室" : `${f}F`; };
  const tanksInShop = () => shop.plants.filter((q) => q.deco === "tank");

  // a jellyfish's two main colours, for the little swimmers in the scene's tanks
  const jellyColorCache = new Map();
  function jellyColors(art) {
    let v = jellyColorCache.get(art);
    if (v) return v;
    const pal = drawingPalette(art, ART_LEN, PAL);
    const n = {};
    for (let i = 0; i < ART_LEN; i++) { const ch = art[i]; if (ch !== "0" && ch !== "1" && ch !== "2") n[ch] = (n[ch] || 0) + 1; }
    const order = Object.keys(n).sort((a, b) => n[b] - n[a]).map((ch) => pal[parseInt(ch, 16)]);
    const bell = order[0] || "#ffb3d1";
    const mix = (hex) => "#" + [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) + 255) / 2).toString(16).padStart(2, "0")).join("");
    v = { bell, top: mix(bell), tent: order[1] || bell };
    jellyColorCache.set(art, v);
    return v;
  }
  // the scene's tank (water at x 90..102, y 53..64): each jellyfish as a small swimmer, staying in the water
  function drawTankSwimmers(c, now, p) {
    const list = p && p.id ? jelliesIn(p.id) : [];
    const kick = Math.max(0, jellyKick - now) / 600;
    list.forEach((j, i) => {
      const col = jellyColors(j.art);
      const n = list.length;
      const base = n === 1 ? 96 : 92 + Math.round((i * 8) / (n - 1));
      const jx = Math.max(92, Math.min(100, base + Math.round(Math.sin(now / (1300 + i * 170) + i * 2.1) * 1.5)));
      const jy = Math.max(56, Math.min(60, 58 + Math.round(Math.sin(now / (700 + i * 90) + i) * 1.5 - kick * 3)));
      R(c, jx - 2, jy, 5, 2, col.bell);
      R(c, jx - 1, jy - 1, 3, 1, col.top);
      const ph = Math.floor((now + i * 150) / 300) % 2;
      R(c, jx - 2, jy + 2 + ph, 1, 2, col.tent);
      R(c, jx, jy + 2, 1, 3, col.tent);
      R(c, jx + 2, jy + 3 - ph, 1, 2, col.tent);
    });
  }

  // the window: the tank enlarged and alive on top, the jellyfish below; one of them up close when picked
  const TV_W = 96, TV_H = 60;
  const jellyFed = new Map(); // jellyfish id -> until when hearts rise over it (performance.now())
  let tankView = null; // { id, sel, sig, spots }
  function openTank(p, sel = null) {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    const wasOpen = editor.classList.contains("open") && editor.dataset.for === "tank";
    tankView = { id: p.id, sel, sig: "", spots: [], panel: "", to: null };
    renderTank(true);
    const z = uiZoom(editor);
    editor.classList.add("open");
    editor.dataset.for = "tank";
    editor.style.maxWidth = Math.floor((window.innerWidth - 20) / z) + "px";
    editor.style.maxHeight = Math.floor((window.innerHeight - 20) / z) + "px";
    if (!wasOpen) {
      editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth * z) / 2)) + "px";
      editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight * z) / 2)) + "px";
    }
    requestAnimationFrame(animateTank);
  }
  const fmtDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const ageOf = (t) => { const days = Math.floor((Date.now() - t) / 86_400_000); return days < 1 ? "今天刚来" : `${days} 天`; };
  // mood in words; the numbers come from the server (GROW in src/jellies.ts)
  const moodName = (v) => (v >= 80 ? "开心" : v >= 60 ? "惬意" : v >= 40 ? "平静" : v >= 20 ? "无精打采" : "闷闷不乐");
  const FULL_ENOUGH = 90; // GROW.fullEnough: a jellyfish this full won't eat
  const HUNGRY = 30;
  const foodCount = () => (myPerks.items && myPerks.items["jelly-food"]) || 0;
  const newReq = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
  const agoText = (t) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? "刚刚" : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`; };
  const meter = (v, tone) => `<span class="meter ${tone}" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.round(v / 10) ? "on" : ""}"></i>`).join("")}</span>`;
  // feed / move / release under a jellyfish's details: one row of buttons; moving and releasing open in place
  // of that row (a list of tanks with room, or a confirmation), so the window never grows a second panel
  function tankActs(sel, mine, others) {
    const food = foodCount();
    const placing = !sel.tank; // still waiting for a tank: moving it is placing it
    if (tankView.panel === "move" && mine) {
      return `<div class="td-acts-panel">
        <div class="muted">${placing ? "住进哪个水母缸？" : "迁移到哪个水母缸？名字、心情和饱腹度都会跟着它"}</div>
        ${others.length ? `<div class="td-tanks">${others.map((t) => `<button class="tog ${tankView.to === t.id ? "on" : ""}" data-to="${t.id}">${tankWhere(t)} 水母缸 <span class="muted">${jelliesIn(t.id).length}/${tankCap(t.id)}</span></button>`).join("")}</div>`
          : `<div class="muted">暂时没有别的有空位的水母缸</div>`}
        <div class="row"><button class="cta light" id="td-cancel">取消</button><button class="cta grow" id="td-move" ${others.some((t) => t.id === tankView.to) ? "" : "disabled"}>${placing ? "住进去" : "迁移"}</button></div>
      </div>`;
    }
    if (tankView.panel === "release" && mine) {
      return `<div class="td-acts-panel warn">
        <div>确定放生「${esc(sel.name)}」吗？它会离开水母缸和你的认养记录，<b>放生后不能找回</b>。</div>
        <div class="row"><button class="cta light" id="td-cancel">取消</button><button class="cta rose grow" id="td-release-go">放生</button></div>
      </div>`;
    }
    const full = sel.fullness >= FULL_ENOUGH;
    const hint = !myKeeper() ? "连接花铺后才能喂养"
      : !food ? `背包里没有水母营养液 · <button class="linkish" id="td-shop">去柜台领</button>`
      : full ? "它现在饱饱的，过一会儿再喂吧" : `喂一份：饱腹度 +35，心情 +10 · 背包里还有 ${food} 份`;
    return `<div class="td-acts">
        <button class="cta" id="td-feed" ${myKeeper() && food && !full ? "" : "disabled"}>${PX.icon("food", 12)} 喂养 <span class="n">×${food}</span></button>
        ${mine ? `<button class="cta light" id="td-move-open">${placing ? "安置" : "迁移"}</button>${placing ? "" : `<button class="cta rose" id="td-release">放生</button>`}` : ""}
      </div>
      <div class="td-hint muted">${hint}</div>`;
  }
  // the window redraws when what it shows changes (someone adopts, renames or moves a jellyfish), never while typing
  function refreshTank() {
    if (!tankView || editor.dataset.for !== "tank" || !editor.classList.contains("open")) return;
    renderTank(false);
  }
  function renderTank(force) {
    const p = shop.plants.find((q) => q.id === tankView.id && q.deco === "tank");
    if (!p) { closeEditor(); return; }
    const list = jelliesIn(p.id);
    const cap = tankCap(p.id);
    const pending = (shop.jellies || []).filter((j) => j.tank === 0 && isMyJelly(j));
    const sel = (shop.jellies || []).find((j) => j.id === tankView.sel && (j.tank === p.id || (j.tank === 0 && isMyJelly(j))));
    if (tankView.sel && !sel) tankView.sel = null;
    if (!sel) tankView.panel = "";
    const sig = JSON.stringify([list, pending, cap, sel || null, tankView.panel, foodCount(), tanksInShop().map((t) => [t.id, t.y, jelliesIn(t.id).length, tankCap(t.id)])]);
    if (!force && sig === tankView.sig) return;
    tankView.sig = sig;
    const rule = ruleOf("jelly");
    const canAdopt = !!myKeeper() && rule.on && (rule.draw || presetsOf("jelly").length) && list.length < cap;
    const adoptLabel = list.length >= cap ? "这个缸满了" : !myKeeper() ? "连接花铺后才能认养" : !rule.on ? "店主暂时没开放认养" : "认养水母";
    const artSlot = (j, cls) => `<span class="${cls}" data-jart="${j.id}"></span>`;
    let body;
    if (sel) {
      const mine = isMyJelly(sel);
      const others = tanksInShop().filter((t) => t.id !== sel.tank && jelliesIn(t.id).length < tankCap(t.id))
        .sort((a, b) => storyOf(a.y) - storyOf(b.y) || a.x - b.x);
      body = `
        <div class="tank-detail">
          ${artSlot(sel, "td-art")}
          <div class="td-info">
            ${mine ? `<label class="td-name">名字<span><input class="inp" id="td-name" maxlength="12" value="${esc(sel.name)}" /><button class="tog" id="td-rename">改名</button></span></label>`
              : `<b class="td-title">${esc(sel.name)}</b>`}
            <dl class="td-facts">
              <dt>品种</dt><dd>${esc(speciesName(sel))}</dd>
              <dt>认养人</dt><dd>${esc(sel.adopter)}${sel.handle ? ` <span class="muted">@${esc(sel.handle)}</span>` : ""}${mine && sel.keeper ? `<span class="chip sage">我</span>` : ""}</dd>
              <dt>认养时间</dt><dd>${fmtDate(sel.adoptedAt)}</dd>
              <dt>年龄</dt><dd>${ageOf(sel.adoptedAt)}</dd>
              <dt>心情</dt><dd>${meter(sel.mood, "sun")}<span>${moodName(sel.mood)}</span></dd>
              <dt>饱腹度</dt><dd>${meter(sel.fullness, "sage")}<span>${sel.fullness}%</span>${sel.fullness < HUNGRY ? `<span class="chip rose">饿了</span>` : ""}</dd>
              ${sel.fedAt ? `<dt>上次喂养</dt><dd>${esc(sel.fedBy || "路人")} · ${agoText(sel.fedAt)}</dd>` : ""}
            </dl>
          </div>
        </div>
        ${tankActs(sel, mine, others)}
        <div class="row"><button class="cta light" id="td-back">${PX.icon("back", 12)} 返回</button></div>`;
    } else {
      body = `
        <div class="tank-head"><span>缸里的水母</span><span class="muted">${list.length}/${cap}</span></div>
        <div class="tank-list">${list.map((j) => `<button type="button" class="tank-j" data-j="${j.id}">${artSlot(j, "tj-art")}
            <span class="tj-name">${esc(j.name)}${isMyJelly(j) && j.keeper ? ` <span class="chip sage">我</span>` : ""}</span>
            <span class="tj-sub muted">${esc(speciesName(j))} · ${esc(j.adopter)}</span></button>`).join("") || `<p class="muted tank-empty">这个缸还空着，认养第一只水母吧</p>`}</div>
        ${pending.length ? `<div class="tank-pending"><div class="muted">待安置的水母 · 它们还没有住进水母缸</div>${pending.map((j) => `<div class="tp-row">${artSlot(j, "tj-art")}<span>${esc(j.name)}</span>
            <button class="tog" data-j="${j.id}">看看</button><button class="tog on" data-place="${j.id}" ${list.length >= cap ? "disabled" : ""}>住进这个缸</button></div>`).join("")}</div>` : ""}
        <div class="row"><button class="cta grow" id="tank-adopt" ${canAdopt ? "" : "disabled"}>${adoptLabel}</button></div>`;
    }
    const keepCanvas = editor.dataset.for === "tank" && editor.querySelector(".tank-view");
    editor.innerHTML = `
      <div class="pw-title"><span class="pw-badge">${PX.icon("jelly", 18)}</span><span class="pw-name">水母缸</span><span class="pw-sub">${tankWhere(p)} · JELLY</span><span class="pw-seam"></span><span class="pw-keys"><button class="pw-key" id="tank-x" aria-label="关闭">${PX.icon("close", 12)}</button></span></div>
      <div class="tank-stage"></div>
      <div class="tank-body">${body}</div>`;
    const stage = editor.querySelector(".tank-stage");
    const cv = keepCanvas || Object.assign(document.createElement("canvas"), { width: TV_W, height: TV_H, className: "tank-view" });
    cv.setAttribute("aria-label", `放大的水母缸，${list.length} 只水母`);
    stage.appendChild(cv);
    editor.querySelectorAll("[data-jart]").forEach((el) => {
      const j = (shop.jellies || []).find((x) => x.id === Number(el.dataset.jart));
      if (j) el.appendChild(miniCanvas(j.art, 0, "bloom", "jelly"));
    });
    editor.querySelector("#tank-x").onclick = closeEditor;
    editor.querySelectorAll("[data-j]").forEach((b) => { b.onclick = () => { tankView.sel = Number(b.dataset.j); renderTank(true); }; });
    editor.querySelectorAll("[data-place]").forEach((b) => { b.onclick = () => send({ type: "jelly", op: "move", id: Number(b.dataset.place), tank: p.id }); });
    const adopt = editor.querySelector("#tank-adopt");
    if (adopt) adopt.onclick = () => { ed.tank = p.id; openEditor("adopt"); };
    const back = editor.querySelector("#td-back");
    if (back) back.onclick = () => { tankView.sel = null; renderTank(true); };
    const rename = editor.querySelector("#td-rename");
    if (rename) rename.onclick = () => {
      const name = editor.querySelector("#td-name").value.trim();
      if (!name) { showNotice("名字不能为空"); return; }
      send({ type: "jelly", op: "rename", id: sel.id, name });
    };
    const on = (id, fn) => { const b = editor.querySelector(id); if (b) b.onclick = fn; };
    const panel = (name) => { tankView.panel = name; tankView.to = null; renderTank(true); };
    on("#td-feed", (e) => { e.currentTarget.disabled = true; send({ type: "jelly", op: "feed", id: sel.id, req: newReq() }); });
    on("#td-shop", () => { cafeTab = "items"; openCafe(); });
    on("#td-move-open", () => panel("move"));
    on("#td-release", () => panel("release"));
    on("#td-cancel", () => panel(""));
    editor.querySelectorAll("[data-to]").forEach((b) => { b.onclick = () => { tankView.to = Number(b.dataset.to); renderTank(true); }; });
    on("#td-move", () => send({ type: "jelly", op: "move", id: sel.id, tank: tankView.to }));
    on("#td-release-go", (e) => { e.currentTarget.disabled = true; send({ type: "jelly", op: "release", id: sel.id, req: newReq() }); });
    // pick a jellyfish by tapping it in the big tank
    cv.onclick = (e) => {
      const r = cv.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * TV_W, y = ((e.clientY - r.top) / r.height) * TV_H;
      const hit = tankView.spots.find((s) => x >= s.x - 1 && x <= s.x + ART_W + 1 && y >= s.y - 1 && y <= s.y + ART_H + 1);
      if (hit) { tankView.sel = hit.id; renderTank(true); }
    };
  }
  // the enlarged tank: glass, water, sand, swaying weed, rising bubbles, and every jellyfish drifting inside it
  function drawTankView(g, now) {
    const list = jelliesIn(tankView.id);
    R(g, 0, 0, TV_W, TV_H, INK);
    R(g, 1, 1, TV_W - 2, TV_H - 2, "#eaf6f9");
    R(g, 1, 6, TV_W - 2, TV_H - 7, "#c7e8f1");
    R(g, 1, 30, TV_W - 2, TV_H - 31, "#b6dfee");
    R(g, 3, 9, 1, 14, "#ffffff"); R(g, 4, 8, 1, 2, "#ffffff");
    R(g, 1, TV_H - 7, TV_W - 2, 6, "#e9d8a6");
    for (let x = 4; x < TV_W - 4; x += 7) R(g, x, TV_H - 5 + ((x >> 3) % 2), 1, 1, "#cdb47a");
    for (const [wx, hgt, ph] of [[12, 18, 0], [16, 12, 1.3], [80, 16, 2.1], [84, 10, 0.4]]) {
      for (let k = 0; k < hgt; k++) {
        const sway = Math.round(Math.sin(now / 900 + k * 0.35 + ph) * (k / hgt) * 2);
        R(g, wx + sway, TV_H - 8 - k, 1, 1, k % 3 ? "#4b8b3b" : "#68b054");
      }
    }
    for (let b = 0; b < 6; b++) {
      const span = TV_H - 16;
      const y = TV_H - 9 - ((now / 40 + b * 23) % span);
      const x = 22 + b * 11 + Math.round(Math.sin(now / 500 + b) * 1);
      R(g, x, Math.round(y), b % 2 ? 1 : 2, b % 2 ? 1 : 2, "#ffffff");
    }
    const spots = [];
    list.forEach((j, i) => {
      const n = list.length;
      const bx = 8 + Math.round(((i + 0.5) / n) * (TV_W - 16 - ART_W));
      const x = Math.max(3, Math.min(TV_W - 3 - ART_W, bx + Math.round(Math.sin(now / (2400 + i * 300) + i * 1.7) * 7)));
      const by = 10 + ((i * 11) % 16);
      const y = Math.max(8, Math.min(TV_H - 9 - ART_H, by + Math.round(Math.sin(now / (1300 + i * 170) + i) * 4)));
      const ph = Math.floor((now + i * 170) / 300) % 2;
      drawArtRows(g, j.art, x, y, (r) => (r >= ART_H - 5 ? (r + ph) % 2 : 0));
      if (j.id === tankView.sel) { R(g, x + 4, y - 5, 3, 1, "#ffcf4a"); R(g, x + 5, y - 4, 1, 1, "#ffcf4a"); }
      const fed = jellyFed.get(j.id);
      if (fed && fed > now) {
        // a few pixel hearts rising from a jellyfish that was just fed
        const t = 1 - (fed - now) / 1600;
        for (let h = 0; h < 3; h++) {
          const hx = x + 1 + h * 4, hy = Math.round(y - 2 - t * 10 - (h % 2) * 3);
          R(g, hx, hy, 1, 1, "#e5484d"); R(g, hx + 2, hy, 1, 1, "#e5484d"); R(g, hx, hy + 1, 3, 1, "#e5484d"); R(g, hx + 1, hy + 2, 1, 1, "#e5484d");
        }
      }
      spots.push({ id: j.id, x, y });
    });
    tankView.spots = spots;
  }
  function animateTank() {
    const cv = tankView && editor.dataset.for === "tank" && editor.classList.contains("open") && editor.querySelector(".tank-view");
    if (!cv) return;
    drawTankView(cv.getContext("2d"), performance.now());
    requestAnimationFrame(animateTank);
  }

  // ---------- shop owner: choose what visitors may add ----------
  function openOwnerPanel() {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    const cfg = {};
    for (const k of KINDS) {
      const r = savedRule(k);
      const keys = templates.filter((t) => (t.kind || "flower") === k).map((t) => t.key);
      cfg[k] = { on: r.on, draw: r.draw, only: new Set(r.only || keys), keys };
    }
    // house size: same limits as cleanHouse() in src/index.ts. The greenhouse is not a floor you pick:
    // it is always one more floor on top of the ordinary ones, or none.
    const h0 = shop.config && shop.config.house;
    const house = { floors: h0 && Number.isInteger(h0.floors) ? h0.floors : MAX_STORIES - (greenhouseFloor() ? 1 : 0), width: W, greenhouse: !!greenhouseFloor(),
      windows: { ...((h0 && h0.windows) || {}) } };
    ownerWins = house.windows;
    const HOUSE_STEPS = { get floors() { return [house.greenhouse ? 1 : 2, house.greenhouse ? 11 : 12, 1]; }, width: [200, 480, 20] };
    editor.innerHTML = `
      <div class="own-house">
        ${[["floors", "楼层"], ["width", "宽度"]].map(([key, label]) => `
          <span class="step" data-h="${key}">${label}
            <button class="tog" data-d="-1" aria-label="${label}减少">−</button>
            <output></output>
            <button class="tog" data-d="1" aria-label="${label}增加">+</button>
          </span>`).join("")}
        <button class="tog" id="own-gh" aria-pressed="false" title="温室固定在最顶层，楼层增减时会跟着上下移动">顶楼温室</button>
        <button class="tog" id="own-arrange">摆家具</button>
        <button class="tog" id="own-decor" aria-expanded="false">楼层装修</button>
      </div>
      <div class="own-win" hidden>
        <div class="muted">楼层装修 · 背墙 · 点一下马上能看到，保存后大家才看得到。切换不会移动或删除任何东西</div>
        <div class="own-win-list"></div>
      </div>
      <div class="own-gh">
        <div class="muted">温室通行证 · 没在柜台消费过的访客，也可以由店主直接放进温室</div>
        <div class="own-gh-list"><span class="muted">正在查看店里的访客…</span></div>
      </div>
      ${KINDS.map((k) => `
        <div class="own-kind" data-kind="${k}">
          <div class="ed-kinds">
            <button class="tog" data-t="on">${KIND_NAMES[k]}</button>
            <button class="tog" data-t="draw">自己画</button>
          </div>
          <div class="ed-tpl"></div>
        </div>`).join("")}
      <div class="row">
        <button class="cta light" id="own-cancel" aria-label="关闭">×</button>
        <button class="cta grow" id="own-save">保存</button>
      </div>`;
    {
      const list = editor.querySelector(".own-win-list");
      const paint = () => {
        const wins = house.windows;
        list.innerHTML = Array.from({ length: topStory + 1 }, (_, i) => topStory - i).map((k) => {
          const name = k === greenhouseFloor() - 1 ? "温室" : `${k + 1}F`;
          const st = winStyleAt(k);
          return `<span class="own-win-row"><b>${name}</b><button class="tog ${st === "classic" ? "on" : ""}" data-wk="${k}" data-ws="classic">普通窗</button><button class="tog ${st === "full" ? "on" : ""}" data-wk="${k}" data-ws="full">落地窗</button></span>`;
        }).join("");
        list.querySelectorAll("[data-wk]").forEach((b) => {
          b.onclick = () => {
            const k = Number(b.dataset.wk);
            if (b.dataset.ws === "full") wins[k + 1] = "full"; else delete wins[k + 1];
            paint();
          };
        });
      };
      paint();
    }
    const sync = () => {
      for (const el of editor.querySelectorAll(".own-kind")) {
        const c = cfg[el.dataset.kind];
        el.querySelector("[data-t=on]").classList.toggle("on", c.on);
        el.querySelector("[data-t=draw]").classList.toggle("on", c.draw);
        el.querySelector("[data-t=draw]").disabled = !c.on;
        el.querySelectorAll(".ed-tpl button").forEach((b) => {
          b.classList.toggle("off", !c.only.has(b.dataset.key));
          b.disabled = !c.on;
        });
        el.classList.toggle("dim", !c.on);
      }
      for (const el of editor.querySelectorAll(".own-house .step")) {
        const key = el.dataset.h;
        const [min, max] = HOUSE_STEPS[key];
        el.querySelector("output").textContent = key === "width" ? house[key] : `${house[key]}层`;
        el.querySelector("[data-d='-1']").disabled = house[key] <= min;
        el.querySelector("[data-d='1']").disabled = house[key] >= max;
      }
    };
    for (const el of editor.querySelectorAll(".own-house .step")) {
      const key = el.dataset.h;
      for (const b of el.querySelectorAll("button")) {
        b.onclick = () => {
          const [min, max, step] = HOUSE_STEPS[key];
          house[key] = Math.min(max, Math.max(min, house[key] + Number(b.dataset.d) * step));
          sync();
        };
      }
    }
    for (const el of editor.querySelectorAll(".own-kind")) {
      const k = el.dataset.kind;
      const c = cfg[k];
      el.querySelector("[data-t=on]").onclick = () => { c.on = !c.on; sync(); };
      el.querySelector("[data-t=draw]").onclick = () => { c.draw = !c.draw; sync(); };
      const tpl = el.querySelector(".ed-tpl");
      for (const t of templates.filter((t) => (t.kind || "flower") === k)) {
        const b = document.createElement("button");
        b.title = t.name || "";
        b.dataset.key = t.key;
        b.setAttribute("aria-label", t.name || t.key);
        if (t.fixture) b.className = "fx";
        b.appendChild(t.fixture ? fixtureCanvas(t.key, 44, 44) : miniCanvas(t.art, 0, "bloom", k));
        b.onclick = () => { c.only.has(t.key) ? c.only.delete(t.key) : c.only.add(t.key); sync(); };
        tpl.appendChild(b);
      }
    }
    sync();
    const ghBtn = editor.querySelector("#own-gh");
    const syncGh = () => {
      ghBtn.classList.toggle("on", house.greenhouse);
      ghBtn.setAttribute("aria-pressed", String(house.greenhouse));
      ghBtn.textContent = house.greenhouse ? "顶楼温室：开" : "顶楼温室：关";
    };
    ghBtn.onclick = () => {
      house.greenhouse = !house.greenhouse;
      const [min, max] = HOUSE_STEPS.floors;
      house.floors = Math.min(max, Math.max(min, house.floors));
      syncGh();
      sync();
    };
    syncGh();
    editor.querySelector("#own-arrange").onclick = () => { closeEditor(); setArranging(true); };
    onPerks = null;
    send({ type: "grants" });
    editor.querySelector("#own-cancel").onclick = closeEditor;
    const decorBtn = editor.querySelector("#own-decor");
    decorBtn.onclick = () => {
      const box = editor.querySelector(".own-win");
      box.hidden = !box.hidden;
      decorBtn.classList.toggle("on", !box.hidden);
      decorBtn.setAttribute("aria-expanded", String(!box.hidden));
    };
    editor.querySelector("#own-save").onclick = () => {
      const out = { house };
      for (const k of KINDS) {
        const c = cfg[k];
        // everything ticked means every preset, including ones added later
        out[k] = { on: c.on, draw: c.draw, only: c.keys.every((key) => c.only.has(key)) ? null : [...c.only] };
      }
      send({ type: "config", config: out });
      tone([523, 784], 0.05);
      closeEditor();
    };
    const z = uiZoom(editor);
    editor.classList.add("open");
    editor.dataset.for = "owner";
    editor.style.maxWidth = Math.floor((window.innerWidth - 20) / z) + "px";
    editor.style.maxHeight = Math.floor((window.innerHeight - 20) / z) + "px";
    editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth * z) / 2)) + "px";
    editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight * z) / 2)) + "px";
  }

  // ---------- character editor ----------
  const ch = { art: null, color: 1, drawing: false, erase: false };

  function setSprite(sprite) {
    mySprite = validSprite(sprite) ? sprite : "";
    store.set("fs_sprite", mySprite);
    const a = myAvatar();
    if (a) a.sprite = mySprite;
  }

  function openCharEditor() {
    closePop();
    closeEmotes();
    if (mode) stopPlacing();
    const draft = store.get("fs_sprite_draft", "");
    const start = mySprite || (validSprite(draft) ? draft : spriteFromLook(myLook));
    ch.art = start.slice(0, CHAR_LEN).split("");
    ch.palette = drawingPalette(start, CHAR_LEN, CPAL);
    editor.innerHTML = `
      <div class="ed-main">
        <canvas id="ch-grid" width="${CHAR_W * 16}" height="${CHAR_H * 16}"></canvas>
        <div class="ed-side">
          <div class="ed-pal" id="ch-pal"></div>
          <label class="ed-custom" title="修改选中的颜色，同色像素会一起变化">自选颜色<input type="color" id="ch-custom" aria-label="修改当前颜色" /></label>
          <div class="ch-prev"><canvas width="${CHAR_W * 2 + 3}" height="${CHAR_H + 2}"></canvas></div>
          <button class="cta light" id="ch-photo" title="选一张照片，自动变成像素小人（也可以拖进画板或粘贴）">导入照片</button>
          <input type="file" id="ch-file" accept="image/*" hidden />
          <button class="cta light" id="ch-reset">原来的样子</button>
          <button class="cta light" id="ch-clear">清空</button>
        </div>
      </div>
      <div class="ch-imp" id="ch-imp" hidden>
        <label><input type="checkbox" data-o="removeBg" checked />去背景</label>
        <label><input type="checkbox" data-o="outline" checked />描边</label>
        <label>配色 <select data-o="adaptive"><option value="1">照片原色</option><option value="">店里的颜色</option></select></label>
        <span class="muted" id="ch-imp-msg" aria-live="polite"></span>
      </div>
      <div class="row">
        <button class="cta light" id="ch-cancel" aria-label="关闭">×</button>
        <button class="cta grow" id="ch-wear">换上</button>
      </div>`;

    const pal = editor.querySelector("#ch-pal");
    for (let i = 0; i < 16; i++) {
      const b = document.createElement("button");
      if (i === 0) b.className = "erase";
      else b.style.background = ch.palette[i];
      b.setAttribute("aria-label", i === 0 ? "橡皮" : "颜色 " + i);
      if (i === ch.color) b.classList.add("sel");
      b.onclick = () => {
        ch.color = i;
        if (i) editor.querySelector("#ch-custom").value = ch.palette[i];
        pal.querySelectorAll("button").forEach((x) => x.classList.remove("sel"));
        b.classList.add("sel");
      };
      pal.appendChild(b);
    }
    const custom = editor.querySelector("#ch-custom");
    custom.value = ch.palette[ch.color || 1];
    custom.oninput = () => {
      if (!ch.color) ch.color = 1;
      ch.palette[ch.color] = custom.value;
      pal.querySelectorAll("button").forEach((b, i) => { b.classList.toggle("sel", i === ch.color); if (i) b.style.background = ch.palette[i]; });
      store.set("fs_sprite_draft", encodeDrawing(ch.art, ch.palette, CPAL));
      renderCharGrid();
    };

    const grid = editor.querySelector("#ch-grid");
    const paint = (e) => {
      const r = grid.getBoundingClientRect();
      const c = Math.floor(((e.clientX - r.left) / r.width) * CHAR_W);
      const row = Math.floor(((e.clientY - r.top) / r.height) * CHAR_H);
      if (c < 0 || c >= CHAR_W || row < 0 || row >= CHAR_H) return;
      const v = (ch.erase ? 0 : ch.color).toString(16);
      if (ch.art[row * CHAR_W + c] !== v) {
        ch.art[row * CHAR_W + c] = v;
        renderCharGrid();
      }
    };
    grid.addEventListener("pointerdown", (e) => {
      ch.drawing = true;
      ch.erase = e.button === 2;
      try { grid.setPointerCapture(e.pointerId); } catch {}
      paint(e);
    });
    grid.addEventListener("pointermove", (e) => { if (ch.drawing) paint(e); });
    grid.addEventListener("pointerup", () => {
      ch.drawing = false;
      store.set("fs_sprite_draft", encodeDrawing(ch.art, ch.palette, CPAL));
    });
    grid.addEventListener("contextmenu", (e) => e.preventDefault());

    // ---- a photo becomes a drawing you can keep editing (public/pixelize.js) ----
    let photo = null; // kept so the options can redo the conversion
    const imp = editor.querySelector("#ch-imp");
    const impMsg = editor.querySelector("#ch-imp-msg");
    const fileIn = editor.querySelector("#ch-file");
    const fromPhoto = () => {
      if (!photo) return;
      const opt = (k) => imp.querySelector(`[data-o=${k}]`);
      const adaptive = !!opt("adaptive").value;
      const r = PXIZE.fromImage(photo, { w: CHAR_W, h: CHAR_H, palette: CPAL, ink: 1, adaptive, colors: adaptive ? 0 : 8,
        removeBg: opt("removeBg").checked, outline: opt("outline").checked });
      ch.art = r.idx.map((v) => (v < 0 ? 0 : v).toString(16));
      ch.palette = r.palette;
      pal.querySelectorAll("button").forEach((b, i) => { if (i) b.style.background = ch.palette[i]; });
      custom.value = ch.palette[ch.color || 1];
      store.set("fs_sprite_draft", encodeDrawing(ch.art, ch.palette, CPAL));
      renderCharGrid();
    };
    const loadPhoto = async (f) => {
      if (!f) return;
      imp.hidden = false;
      const bmp = await PXIZE.decode(f);
      if (!bmp) { impMsg.textContent = "打不开这张图，换成 15MB 以内的 JPG 或 PNG 试试"; return; }
      photo = bmp;
      impMsg.textContent = "转好啦，可以接着画";
      fromPhoto();
    };
    editor.querySelector("#ch-photo").onclick = () => fileIn.click();
    fileIn.onchange = () => { loadPhoto(fileIn.files[0]); fileIn.value = ""; };
    imp.onchange = fromPhoto;
    grid.addEventListener("dragover", (e) => { e.preventDefault(); grid.classList.add("drop"); });
    grid.addEventListener("dragleave", () => grid.classList.remove("drop"));
    grid.addEventListener("drop", (e) => { e.preventDefault(); grid.classList.remove("drop"); loadPhoto(e.dataTransfer.files[0]); });
    editor.onpaste = (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f && editor.querySelector("#ch-grid") === grid) { e.preventDefault(); loadPhoto(f); } };

    editor.querySelector("#ch-reset").onclick = () => { ch.art = spriteFromLook(myLook).split(""); ch.palette = CPAL.slice(); pal.querySelectorAll("button").forEach((b, i) => { if (i) b.style.background = ch.palette[i]; }); custom.value = ch.palette[ch.color || 1]; renderCharGrid(); };
    editor.querySelector("#ch-clear").onclick = () => { ch.art = "0".repeat(CHAR_LEN).split(""); renderCharGrid(); };
    editor.querySelector("#ch-cancel").onclick = closeEditor;
    editor.querySelector("#ch-wear").onclick = () => {
      const art = encodeDrawing(ch.art, ch.palette, CPAL);
      if (ch.art.filter((v) => v !== "0").length < 8) {
        grid.classList.remove("shake");
        void grid.offsetWidth;
        grid.classList.add("shake");
        return;
      }
      setSprite(art);
      store.set("fs_sprite_draft", art);
      send({ type: "profile", sprite: art });
      closeEditor();
      const a = myAvatar();
      if (a) icon("heart", a.x, a.y - 24);
      tone([523, 659, 784], 0.05);
    };

    // one whole screen pixel per cell, as large as the screen allows
    const cell = Math.max(8, Math.min(18, Math.floor((window.innerHeight - 110) / CHAR_H),
      Math.floor((window.innerWidth - 160) / CHAR_W)));
    grid.style.width = CHAR_W * cell + "px";
    grid.style.height = CHAR_H * cell + "px";

    editor.classList.add("open");
    editor.style.maxWidth = window.innerWidth - 20 + "px";
    editor.style.maxHeight = window.innerHeight - 20 + "px";
    editor.style.left = Math.max(10, Math.round((window.innerWidth - editor.offsetWidth) / 2)) + "px";
    editor.style.top = Math.max(10, Math.round((window.innerHeight - editor.offsetHeight) / 2)) + "px";
    renderCharGrid();
  }

  function renderCharGrid() {
    const grid = editor.querySelector("#ch-grid");
    if (!grid) return;
    const ctx = grid.getContext("2d");
    const cell = 16;
    ctx.imageSmoothingEnabled = false;
    for (let r = 0; r < CHAR_H; r++) {
      for (let c = 0; c < CHAR_W; c++) {
        ctx.fillStyle = (r + c) % 2 ? "#f4f1ec" : "#fbfaf7";
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
    const art = encodeDrawing(ch.art, ch.palette, CPAL);
    ctx.drawImage(spriteCanvas(art, false), 0, 0, CHAR_W * cell, CHAR_H * cell);
    ctx.fillStyle = "rgba(38,34,30,0.08)";
    for (let c = 1; c < CHAR_W; c++) ctx.fillRect(c * cell, 0, 1, CHAR_H * cell);
    for (let r = 1; r < CHAR_H; r++) ctx.fillRect(0, r * cell, CHAR_W * cell, 1);
    // the middle column is where you stand
    ctx.fillStyle = "rgba(230,0,18,0.25)";
    ctx.fillRect(6 * cell, CHAR_H * cell - 2, cell, 2);

    // facing both ways, the way others will see you walk about
    const prev = editor.querySelector(".ch-prev canvas");
    const p = prev.getContext("2d");
    p.clearRect(0, 0, prev.width, prev.height);
    p.fillStyle = WALL_COL;
    p.fillRect(0, 0, prev.width, prev.height);
    p.drawImage(spriteCanvas(art, false), 0, 1);
    p.drawImage(spriteCanvas(art, true), CHAR_W + 3, 1);
    p.fillStyle = INK;
    p.fillRect(0, CHAR_H + 1, prev.width, 1);
  }

  function renderGrid() {
    const grid = editor.querySelector("#ed-grid");
    if (!grid) return;
    const ctx = grid.getContext("2d");
    const cell = 16;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, grid.width, grid.height);
    const fixture = ed.bitmap || (ed.deco && editor.querySelector("#ed-tpl .fx.sel canvas"));
    if (fixture) {
      const { cell, left, top } = fixtureGeometry(grid, fixture);
      for (let y = 0; y < fixture.height; y++) {
        for (let x = 0; x < fixture.width; x++) {
          ctx.fillStyle = (x + y) % 2 ? "#f4f1ec" : "#fbfaf7";
          ctx.fillRect(left + x * cell, top + y * cell, cell, cell);
        }
      }
      ctx.drawImage(fixture, left, top, fixture.width * cell, fixture.height * cell);
      return;
    }
    for (let r = 0; r < ART_H; r++) {
      for (let c = 0; c < ART_W; c++) {
        ctx.fillStyle = (r + c) % 2 ? "#f4f1ec" : "#fbfaf7";
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
    const art = encodeDrawing(ed.art, ed.palette, PAL);
    if (ed.kind === "flower") {
      ctx.drawImage(miniCanvas(art, ed.pot), 0, 0, ART_W * cell, (ART_H + 7) * cell);
    } else {
      const c = document.createElement("canvas");
      c.width = ART_W;
      c.height = ART_H;
      drawArtRows(c.getContext("2d"), art, 0, 0, () => 0);
      ctx.drawImage(c, 0, 0, ART_W * cell, ART_H * cell);
    }
    ctx.fillStyle = "rgba(38,34,30,0.08)";
    for (let c = 1; c < ART_W; c++) ctx.fillRect(c * cell, 0, 1, ART_H * cell);
    for (let r = 1; r <= ART_H; r++) ctx.fillRect(0, r * cell, ART_W * cell, 1);
  }

  function closeEditor() {
    editor.classList.remove("open");
    delete editor.dataset.for;
    editor.innerHTML = "";
    ed.drawing = false;
  }

  // ---------- sill of claimed flowers ----------
  function renderSill() {
    sillEl.innerHTML = "";
    for (const f of sill) {
      if (!validDrawing(f.art, ART_LEN)) continue;
      const c = miniCanvas(f.art, f.pot || 0);
      c.title = (f.plantedBy || "路人") + (f.note ? " · " + f.note : "");
      sillEl.appendChild(c);
    }
  }

  // ---------- butterflies on the blank page ----------
  // Clicking the white space releases a butterfly that every visitor sees. It wanders the
  // screen for a few minutes, visiting blooming flowers in the shop, then flies away.

  // Conway's Game of Life gliders, switched off for now:
  /*
  const CELL = 3;
  const GEN_MS = 70;
  let life = new Map();
  let lifeClock = 0;

  function addGlider(sx, sy, c, d) {
    const cx = Math.round(sx / CELL);
    const cy = Math.round(sy / CELL);
    const left = d === 0 || d === 2;
    const up = d < 2;
    for (const [x, y] of [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) {
      const gx = left ? 2 - x : x;
      const gy = up ? 2 - y : y;
      life.set((cx + gx - 1) + "," + (cy + gy - 1), c);
    }
  }

  function lifeStep(bounds) {
    if (!life.size) return;
    const counts = new Map();
    for (const [k, c] of life) {
      const i = k.indexOf(",");
      const x = +k.slice(0, i);
      const y = +k.slice(i + 1);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nk = (x + dx) + "," + (y + dy);
          let e = counts.get(nk);
          if (!e) { e = { n: 0, c: [] }; counts.set(nk, e); }
          e.n++;
          if (e.c.length < 3) e.c.push(c);
        }
      }
    }
    const next = new Map();
    for (const [k, e] of counts) {
      const alive = life.has(k);
      if (e.n === 3 || (alive && e.n === 2)) {
        const i = k.indexOf(",");
        const x = +k.slice(0, i);
        const y = +k.slice(i + 1);
        if (x < bounds.x0 || x > bounds.x1 || y < bounds.y0 || y > bounds.y1) continue;
        let col = alive ? life.get(k) : e.c[0];
        if (!alive && e.c[1] === e.c[2]) col = e.c[1];
        next.set(k, col);
      }
    }
    life = next.size > 5000 ? new Map() : next;
  }
  */

  const FLY_MS = 5 * 60 * 1000;
  const flies = [];

  function hash(n) {
    const v = Math.sin(n * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  }

  function addFly(x, y, c, d) {
    const seed = hash(x * 3.1 + y * 7.7 + c * 13.3);
    const dx = d === 1 || d === 3 ? 1 : -1;
    const dy = d < 2 ? -1 : 1;
    flies.push({
      x, y, ang: Math.atan2(dy, dx), sp: 0.014 + seed * 0.008, c: GLOW[c % GLOW.length],
      seed, ph: seed * 6, born: performance.now(), tx: x + dx * 30, ty: y + dy * 20, leg: -1,
    });
    if (flies.length > 60) flies.shift();
  }

  // every few seconds pick somewhere new: usually a blooming flower, sometimes anywhere on screen
  function flyTarget(f, leg, view) {
    const r = hash(f.seed * 100 + leg);
    const blooms = shop.plants.filter((p) => p.status === "bloom" && (p.kind || "flower") === "flower");
    if (leg > 0 && blooms.length && r < 0.6) {
      const p = blooms[Math.floor(hash(f.seed * 37 + leg * 1.7) * blooms.length)];
      return { x: p.x + (r - 0.3) * 10, y: p.y - 26 };
    }
    return {
      x: view.x0 + 10 + hash(f.seed * 53 + leg) * Math.max(1, view.x1 - view.x0 - 20),
      y: view.y0 + 10 + hash(f.seed * 71 + leg) * Math.max(1, view.y1 - view.y0 - 20),
    };
  }

  function moveFly(f, now, dt, view) {
    const age = now - f.born;
    const leaving = age > FLY_MS;
    if (leaving) {
      f.tx = f.x < (view.x0 + view.x1) / 2 ? view.x0 - 80 : view.x1 + 80;
      f.ty = f.y - 40;
    } else {
      const leg = Math.floor(age / 9000);
      if (leg !== f.leg) {
        f.leg = leg;
        const t = flyTarget(f, leg, view);
        f.tx = t.x;
        f.ty = t.y;
      }
    }
    const dist = Math.hypot(f.tx - f.x, f.ty - f.y);
    let diff = Math.atan2(f.ty - f.y, f.tx - f.x) - f.ang;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const flutter = Math.sin(now / 300 + f.ph) * 1.6 + Math.sin(now / 770 + f.ph * 2);
    f.ang += diff * Math.min(1, (dist < 10 ? 0.002 : 0.005) * dt) + flutter * 0.002 * dt;
    const sp = f.sp * (dist < 10 && !leaving ? 0.6 : 1);
    f.x += Math.cos(f.ang) * sp * dt;
    f.y += Math.sin(f.ang) * sp * dt + Math.sin(now / 180 + f.ph) * 0.05;
    return leaving && (f.x < view.x0 - 40 || f.x > view.x1 + 40);
  }

  function spawnAt(lx, ly, kind, c, d, local) {
    addFly(lx, ly, c, d); // gliders ("g") are off, so everything becomes a butterfly
    if (local) {
      tone([880, 1175], 0.04, 0.012);
      send({ type: "spawn", kind: "b", x: Math.round(lx), y: Math.round(ly), c, d });
    }
  }

  function spawnFromClick(lx, ly) {
    const d = (ly < 100 ? 0 : 2) + (lx < 160 ? 0 : 1);
    spawnAt(lx, ly, "b", rand(16), d, true);
  }

  function drawSky(now, dt) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (sky.width !== vw || sky.height !== vh) {
      sky.width = vw;
      sky.height = vh;
    }
    sg.clearRect(0, 0, vw, vh);
    const r = shell.getBoundingClientRect();
    const sx = r.width / W;
    const sy = r.height / H;
    const ox = r.left;
    const oy = r.top;
    const view = { x0: -ox / sx, x1: (vw - ox) / sx, y0: -oy / sy - yOff, y1: (vh - oy) / sy - yOff };

    const p = Math.max(1, Math.round(sx));
    if (isNight()) {
      // a scatter of stars on the dark page, never over the building
      const bx0 = ox + 3 * sx;
      const bx1 = ox + 311 * sx;
      const by0 = oy + (31 - 31) * sy;
      for (let i = 0; i < 90; i++) {
        const x = Math.floor(((i * 7919) % 1000) / 1000 * vw);
        const y = Math.floor(((i * 104729) % 997) / 997 * vh);
        if (x > bx0 - 6 && x < bx1 + 6 && y > by0 - 6) continue;
        if ((Math.floor(now / 700) + i * 3) % 11 === 0) continue; // twinkle
        sg.fillStyle = i % 9 === 0 ? "#fdf0c2" : "#9aa3c7";
        const sz = i % 13 === 0 ? 2 * p : Math.max(1, Math.round(p * 0.6));
        sg.fillRect(x, y, sz, sz);
      }
    }
    for (let i = flies.length - 1; i >= 0; i--) {
      const f = flies[i];
      if (moveFly(f, now, dt, view)) {
        flies.splice(i, 1);
        continue;
      }
      const X = Math.round((ox + f.x * sx) / p) * p;
      const Y = Math.round((oy + (f.y + yOff) * sy) / p) * p;
      const wing = Math.floor(now / 110 + f.ph) % 2;
      sg.fillStyle = INK;
      sg.fillRect(X, Y, p, p * 3);
      sg.fillStyle = f.c;
      if (wing) {
        sg.fillRect(X - p * 2, Y - p, p * 2, p * 2);
        sg.fillRect(X + p, Y - p, p * 2, p * 2);
        sg.fillRect(X - p, Y + p, p, p);
        sg.fillRect(X + p, Y + p, p, p);
      } else {
        sg.fillRect(X - p, Y, p, p * 2);
        sg.fillRect(X + p, Y, p, p * 2);
      }
    }
  }

  // ---------- server sync ----------
  function send(o) {
    if (o.type === "plant" || o.type === "relocate") o.timezoneOffset = new Date().getTimezoneOffset();
    if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; }
    if (["plant", "relocate", "remove"].includes(o.type)) showNotice("连接已断开，重连后请重试");
    return false;
  }
  let noticeTimer;
  function showNotice(text) {
    let el = $("#action-notice");
    if (!el) { el = document.createElement("div"); el.id = "action-notice"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }

  function applyState(s) {
    if (!s || !Array.isArray(s.plants)) return;
    const cfgBefore = JSON.stringify(shop.config || null);
    setHouse(s.config && s.config.house);
    shop = { ...s, plants: s.plants.filter(inHouse) };
    window.FlowerFeed?.state();
    if (JSON.stringify(shop.config || null) !== cfgBefore) {
      $("#b-plant").hidden = !addableIn("plant").length;
      $("#b-decor").hidden = !addableIn("decor").length;
      if (editor.dataset.for === "add") { if (addableIn(ed.group).length) openEditor(); else closeEditor(); }
    }
    if (mode && mode.kind === "move" && !shop.plants.some((p) => p.id === mode.id)) stopPlacing();
    refreshTank();
    if (popFor && popFor.kind === "plant") {
      const p = shop.plants.find((q) => q.id === popFor.id);
      if (!p) closePop();
      else openPlantPop(p);
    }
  }

  window.__shop = {
    // drink charms, for the feed profile: owned ones, which hang, and their pictures
    charms: () => (menu ? { drinks: menu.drinks, showMax: menu.showMax, owned: myPerks.charms, shown: myPerks.shown } : null),
    charmCanvas: (key, scale = 3) => {
      const d = menu && menu.drinks.find((x) => x.key === key);
      return d ? charmCanvas([...menu.ring, ...d.art], scale) : null;
    },
    setCharms: (shown) => send({ type: "charms", shown }),
    setName: (name) => setName(name),
    openCafe: () => openCafe(),
    greenhouseOpen: () => greenhouseOpenForMe(),
    greenhouseFloor: () => greenhouseFloor(),
    send, ledger: () => shop.ledger, ledgerLine, name: () => myName || "路人",
    online: () => [...avatars.values()].filter(a => !a.leaving).length,
    plants: () => shop.plants,
    templates: () => templates,
    me: () => me,
    art: (p) => itemCanvas(p, 88, 88),
    open: (id) => { const p = shop.plants.find((q) => q.id === id); if (p) openPlantPop(p); },
    floors: () => Array.from({ length: topStory + 1 }, (_, k) => ({ k, name: themeAt(k).name, key: themeAt(k).key,
      count: shop.plants.filter((p) => (p.kind || "flower") === "flower" && !p.deco && storyOf(p.y) === k).length })),
    clientOf: (x, y) => toClient(x, y),
    floorClientY: (k) => toClient(0, FLOOR_Y - k * STORY_H - 33).y,
    walkToFloor(k) {
      const player = myAvatar();
      const y = FLOOR_Y - k * STORY_H;
      // stand where the ladder that brings you there comes out
      if (player && player.ty !== y) walkTo(k > storyOf(player.ty) ? ladderX(k) : ladderX(Math.min(topStory, k + 1)), undefined, undefined, y);
    },
    focus(id) {
      const p = shop.plants.find((q) => q.id === id);
      if (!p) return false;
      const c = toClient(p.x, p.y - 12);
      const w = document.querySelector(".wrap");
      w.scrollBy({ top: c.y - window.innerHeight / 2, behavior: "smooth" });
      setTimeout(() => { icon("heart", p.x, p.y - 30); burst(p.x, p.y - 14, ["#ffd166", "#ffffff"], 10); openPlantPop(p); }, 700);
      return true;
    },
  };

  function plantSpot(p) {
    return { x: p.x, y: p.y };
  }

  function onEvent(ev, prevPlants) {
    const now = performance.now();
    const actor = avatars.get(ev.actor);
    const mine = me && ev.actor === me.sid;
    const p = shop.plants.find((q) => q.id === ev.id) || (prevPlants || []).find((q) => q.id === ev.id);
    const spot = p ? plantSpot(p) : null;
    if (actor && spot) actor.face = Math.sign(spot.x - actor.x) || actor.face;

    if (ev.kind === "jelly") {
      if (ev.op === "feed") {
        jellyFed.set(ev.id, now + 1600);
        jellyKick = now + 600;
        if (mine && !ev.repeat) tone([659, 784, 988], 0.05);
      } else if (ev.op === "release" && tankView && tankView.sel === ev.id) {
        tankView.sel = null;
        tankView.panel = "";
        if (mine) tone([523, 392, 330], 0.05);
        refreshTank();
      }
      return;
    }
    if (ev.kind === "plant" && spot) {
      if (actor) { actor.pose = "plant"; actor.poseUntil = now + 800; }
      burst(spot.x, spot.y - 8, ["#4b8b3b", dominant(p.art)], 14);
      icon("sprout", spot.x, spot.y - 20);
      if (mine) tone([392, 523, 659]);
      const card = mine && (p.kind || "flower") === "flower" && templates.find((t) => t.kind === "flower" && t.art === p.art);
      if (card) {
        const got = store.get("fs_cards", {});
        got[card.key] = (got[card.key] || 0) + 1;
        store.set("fs_cards", got);
      }
    } else if (ev.kind === "water" && spot) {
      if (actor) { actor.pose = "water"; actor.poseUntil = now + 1500; }
      rain(spot.x, spot.y - 26);
      icon("drop", spot.x, spot.y - 26);
      if (mine) tone([523, 659, 784], 0.05);
    } else if (ev.kind === "claim" && ev.plant) {
      const sp = plantSpot(ev.plant);
      burst(sp.x, sp.y - 14, [dominant(ev.plant.art), "#ffd166"], 20, 1.2, 1.4);
      icon("heart", sp.x, sp.y - 26);
      catAwakeUntil = now + 3500;
      if (actor) {
        actor.carry = { art: ev.plant.art, pot: ev.plant.pot };
        actor.carryUntil = now + 9000;
        icon("heart", actor.x, actor.y - 46);
      }
      if (mine) {
        // the flower is yours now: carry it about until you set it down somewhere
        const cur = shop.plants.find((q) => q.id === ev.id);
        if (cur && actor) {
          actor.carryUntil = Infinity;
          startPlacing({ kind: "move", itemKind: "flower", season: cur.season || "", id: cur.id, art: cur.art, pot: cur.pot, status: cur.status, carry: true });
          showNotice(cur.season && cur.season !== nowSeason() ? greenhouseHint() :
            lastPointerType === "mouse" ? "已认领，点击绿框位置放下花" : "已认领，点选位置后按 ✓ 放下花");
        }
        tone([523, 659, 784, 1046], 0.07);
        sill.unshift({ art: ev.plant.art, pot: ev.plant.pot, plantedBy: ev.plant.plantedBy, note: ev.plant.note });
        sill = sill.slice(0, 8);
        store.set("fs_sill", sill);
        renderSill();
      }
    } else if (ev.kind === "remove" && spot) {
      burst(spot.x, spot.y - 8, ["#c9c3b8", "#ffffff"], 12);
    } else if (ev.kind === "relocate" && spot) {
      if (mine && mode?.pending && mode.id === ev.id) {
        stopPlacing();
        const st = standBy(spot);
        walkTo(st.x, null, spot.x, st.y);
      }
      if (actor) actor.carry = null; // set down
      burst(spot.x, spot.y - 12, ["#ffd166", "#ffffff"], 10);
    }
  }

  // signed in with X: the shop keeps your character, so take whatever it has
  function adoptSelf(p, withPos) {
    myName = p.name === "路人" ? "" : p.name || "";
    store.set("fs_name", myName);
    if (Array.isArray(p.look)) { myLook = p.look; store.set("fs_look", myLook); }
    mySprite = validSprite(p.sprite) ? p.sprite : "";
    store.set("fs_sprite", mySprite);
    if (withPos && Number.isFinite(p.x) && Number.isFinite(p.y)) store.set("fs_pos", { x: p.x, y: p.y });
    const a = myAvatar();
    if (a) { a.name = myName || "路人"; a.look = myLook; a.sprite = mySprite; }
  }

  function connect() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.onopen = () => {
      const pos = store.get("fs_pos", null);
      send({ type: "hello", vid, name: myName || "路人", look: myLook, sprite: mySprite, ...(pos && { x: pos.x, y: pos.y }) });
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "feed-result" || m.type === "feed-update") { window.FlowerFeed?.message(m); return; }
      if (m.type === "welcome") {
        me = { sid: m.you.sid, owner: m.you.owner, isOwner: !!m.you.isOwner };
        if (m.perks) myPerks = m.perks;
        $("#b-owner").hidden = !me.isOwner;
        if (m.you.synced) adoptSelf(m.you, true);
        for (const a of avatars.values()) if (a.bubbleEl) a.bubbleEl.remove();
        avatars.clear();
        for (const p of m.peers) avatars.set(p.sid, makeAvatar(p, false));
        const mine = makeAvatar({ ...m.you, look: myLook, sprite: mySprite }, true);
        avatars.set(me.sid, mine);
        applyState(m.state);
        window.FlowerFeed?.connected(m.you);
        if (!store.get("fs_pos", null)) walkTo(40 + rand(60)); // first visit: walk in from the door
      } else if (m.type === "perks") {
        myPerks = m.perks;
        if (myAvatar()) myAvatar().charms = myPerks.shown;
        if (m.bought) celebratePurchase(m.bought, m.greenhouseNow);
        if (onPerks) onPerks(m);
        refreshTank();
        refreshBag();
        window.FlowerFeed?.perks?.();
      } else if (m.type === "grants") {
        renderGrants(m.list);
      } else if (m.type === "self") {
        adoptSelf(m, false);
      } else if (m.type === "peer") {
        const a = avatars.get(m.peer.sid);
        if (a) { a.name = m.peer.name; a.look = m.peer.look; a.avatar = m.peer.avatar || ""; a.sprite = validSprite(m.peer.sprite) ? m.peer.sprite : ""; a.charms = m.peer.charms || []; }
        else avatars.set(m.peer.sid, makeAvatar(m.peer, true));
        window.FlowerFeed?.state();
      } else if (m.type === "leave") {
        const a = avatars.get(m.sid);
        if (a) { a.tx = 20; a.ty = GY; a.leaving = true; a.arrive = null; }
        window.FlowerFeed?.state();
      } else if (m.type === "move") {
        const a = avatars.get(m.sid);
        if (a) { a.tx = m.x; if (Number.isFinite(m.y)) a.ty = m.y; a.leaving = false; }
      } else if (m.type === "emote") {
        showBubble(avatars.get(m.sid), m.e);
      } else if (m.type === "poke") {
        const to = avatars.get(m.to);
        const from = avatars.get(m.from);
        if (to) icon("heart", to.x, to.y - 26);
        if (from && to) from.face = Math.sign(to.x - from.x) || from.face;
        if (me && m.to === me.sid) tone([784, 988], 0.05);
      } else if (m.type === "spawn") {
        spawnAt(m.x, m.y, m.kind, m.c, m.d, false);
      } else if (m.type === "state") {
        const prev = shop.plants;
        applyState(m.state);
        if (m.event) onEvent(m.event, prev);
      } else if (m.type === "error") {
        if (mode?.pending) {
          mode.pending = false;
          if (m.code === "owner" || m.code === "gone") stopPlacing();
        }
        showNotice(({ jelly: "水母现在住在水母缸里：点一下水母缸就能认养", "tank-busy": "缸里还有水母，先把它们转到别的水母缸", "tank-full": "这个水母缸满了", "same-tank": "它已经住在这个缸里了", tank: "找不到这个水母缸", name: "名字不能为空", off: "店主暂时没有开放", season: greenhouseHint(), taken: "这盆花已被认领或属于你", notyet: "花开后才能认领", spot: "这里空间不足，请换个位置", owner: "请用物品主人或店主账号操作", slow: "操作太快，请稍等后重试", gone: "物品已不存在，请刷新", full: "花铺已满，请先移除一些物品", greenhouse: GREENHOUSE_LOCKED, seeds: "这个季节的花要先在柜台买种子包，再种进温室", have: "已经有这个种子包啦", item: "柜台没有这个", "no-food": "背包里没有水母营养液了，去柜台领一些吧", "not-hungry": "它现在饱饱的，过一会儿再喂吧", stack: "背包里放不下这么多了（每种最多 999 份）", qty: "数量不对，一次可以领 1～20 份", req: "请求无效，请刷新页面后再试" })[m.code] || "操作未成功，请重试");
        const a = myAvatar();
        const at = lastTry || (a ? { x: a.x, y: GY - 26 } : { x: 160, y: 100 });
        icon("no", at.x, at.y);
        if (m.code === "season") sayMine(greenhouseHint());
        lastTry = null;
        if (a && !mode) a.carry = null;
        tone([220, 165], 0.08);
      }
    };
    ws.onclose = () => {
      window.FlowerFeed?.disconnected();
      if (mode?.pending) mode.pending = false;
      ws = null;
      setTimeout(connect, 1500);
    };
  }

  setInterval(() => send({ type: "ping" }), 15000);

  // ---------- input ----------
  // touch placing: tap or drag to move the flower around, then tap it again (or ✓) to set it down
  let drag = null;
  let ignoreClickUntil = 0;

  cv.addEventListener("pointerdown", (e) => {
    lastPointerType = e.pointerType || "mouse";
    if (!mode || lastPointerType === "mouse") return;
    const { lx, ly } = toScene(e.clientX, e.clientY);
    const gh = mode.ghost;
    const onGhost = !!gh && Math.abs(lx - gh.x) <= 10 && ly >= gh.y - 30 && ly <= gh.y + 8;
    // grabbing the flower keeps it under the same spot of the finger instead of jumping
    const anchor = (mode.deco || paintedFixtureKey(mode.art)) ? sizeOf(modeItem()).h / 2 : 11;
    drag = { cx: e.clientX, cy: e.clientY, onGhost, moved: false, dx: onGhost ? gh.x - lx : 0, dy: onGhost ? gh.y - anchor - ly : 0 };
    try { cv.setPointerCapture(e.pointerId); } catch {}
  });

  cv.addEventListener("pointerup", (e) => {
    if (!drag || !mode) { drag = null; return; }
    const d = drag;
    drag = null;
    ignoreClickUntil = performance.now() + 500;
    if (d.moved) return;
    const { lx, ly } = toScene(e.clientX, e.clientY);
    if (d.onGhost) { placeHere(); return; }
    const gh = snap(lx, ly, mode.id, modeItem());
    if (gh) mode.ghost = gh;
    else if (!inBuilding(lx, ly)) stopPlacing();
  });

  cv.addEventListener("pointercancel", () => { drag = null; });

  function placeHere() {
    const gh = mode && mode.ghost;
    if (!gh) return;
    if (!gh.ok) {
      showNotice(!seasonOk(mode.season, gh.y) ? greenhouseHint() : "这里空间不足，请选择绿框位置");
      icon("no", gh.x, gh.y - 26);
      tone([220], 0.06);
      return;
    }
    const isFlower = mode.kind === "plant" ? (mode.itemKind || "flower") === "flower" : (shop.plants.find((q) => q.id === mode.id) || {}).kind === "flower";
    const from = mode.kind === "plant" ? null : shop.plants.find((q) => q.id === mode.id);
    if (isFlower && lockedGreenhouseAt(gh.y) && !(from && lockedGreenhouseAt(from.y))) {
      showNotice(GREENHOUSE_LOCKED); icon("no", gh.x, gh.y - 26); tone([220], 0.06); return;
    }
    confirmPlacing(gh);
  }

  cv.addEventListener("pointermove", (e) => {
    const { lx, ly } = toScene(e.clientX, e.clientY);
    if (drag && mode) {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 8) return;
      drag.moved = true;
      const gh = snap(lx + drag.dx, ly + drag.dy, mode.id, modeItem());
      if (gh) mode.ghost = gh;
      return;
    }
    if (mode) {
      if (e.pointerType === "mouse") mode.ghost = snap(lx, ly, mode.id, modeItem());
      cv.style.cursor = mode.ghost ? "none" : "default";
      return;
    }
    hover = hitTest(lx, ly);
    cv.style.cursor = hover || inBuilding(lx, ly) ? "pointer" : "crosshair";
  });

  cv.addEventListener("pointerleave", () => {
    hover = null;
    if (mode && lastPointerType === "mouse") mode.ghost = null;
  });

  cv.addEventListener("contextmenu", (e) => {
    if (mode) { e.preventDefault(); stopPlacing(); }
  });

  cv.addEventListener("click", (e) => {
    if (performance.now() < ignoreClickUntil) return; // already handled as a touch
    const { lx, ly } = toScene(e.clientX, e.clientY);

    if (mode) {
      const gh = snap(lx, ly, mode.id, modeItem());
      if (!gh) { if (!inBuilding(lx, ly)) stopPlacing(); return; }
      mode.ghost = gh;
      placeHere();
      return;
    }

    const hit = hitTest(lx, ly);
    if (!hit) {
      closePop();
      closeEmotes();
      if (inBuilding(lx, ly)) walkTo(lx, undefined, undefined, floorOf(ly));
      else spawnFromClick(lx, ly);
      return;
    }

    if (hit.kind === "avatar") {
      if (me && hit.a.sid === me.sid) {
        const c = toClient(hit.a.x, hit.a.y - 24);
        openEmotes(c.x, c.y);
      } else {
        const target = hit.a;
        const a = myAvatar();
        const side = a && a.x < target.x ? -9 : 9;
        walkTo(target.x + side, () => {
          icon("heart", target.x, target.y - 26);
          send({ type: "poke", to: target.sid });
          tone([659, 880], 0.05);
        }, target.x, target.y);
      }
      return;
    }

    if (hit.kind === "plant") {
      openPlantPop(hit.p);
      return;
    }

    closePop();
    closeEmotes();
    const now = performance.now();
    switch (hit.id) {
      case "seedbox":
        openEditor("plant");
        break;
      case "cafe":
        openCafe();
        break;
      case "donut":
        if (donutBites < 3) {
          donutBites++;
          burst(70 + hit.dx, 126 + hit.dy, ["#ff8fab", "#d9a066"], 6, 0.6, 0.6, 0.05);
          tone([440 + donutBites * 110], 0.05);
          if (donutBites >= 3) donutBackAt = now + 4000;
        }
        break;
      case "cat":
        catAwakeUntil = now + 3000;
        icon("heart", 99 + hit.dx, 116 + hit.dy);
        tone([659, 784, 987]);
        break;
      case "board":
        openLedger(53 + hit.dx, 75 + hit.dy);
        break;
      case "bowl":
        jellyKick = now + 600;
        if (hit.p && hit.p.id) openTank(hit.p);
        burst(96 + hit.dx, 56 + hit.dy, ["#ffffff", "#c7e8f1"], 5, 0.3, 0.5, -0.005);
        tone([988, 1319], 0.05, 0.012);
        break;
      case "lamp":
        lampOn = !lampOn;
        tone([lampOn ? 880 : 440], 0.04);
        break;
      case "poster":
      case "pot": {
        const a = myAvatar();
        const i = hit.id === "poster" ? EMOTES.length - 1 : 3;
        showBubble(a, i);
        send({ type: "emote", e: i });
        break;
      }
    }
  });

  // clicks on the blank page outside the shop
  document.addEventListener("click", (e) => {
    if (e.target === cv) return;
    if (e.target.closest(".panel, #dock, #sill, button, input")) return;
    if (pop.classList.contains("open") || emotesEl.classList.contains("open")) {
      closePop();
      closeEmotes();
      return;
    }
    if (editor.classList.contains("open")) return;
    if (mode) { stopPlacing(); return; }
    const { lx, ly } = toScene(e.clientX, e.clientY);
    spawnFromClick(lx, ly);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (editor.classList.contains("open")) closeEditor();
      else if (mode) stopPlacing();
      else if (arranging) setArranging(false);
      closePop();
      closeEmotes();
    }
  });

  $("#b-plant").onclick = () => {
    if (mode) stopPlacing();
    else openEditor("plant");
  };
  $("#b-decor").onclick = () => {
    if (mode) stopPlacing();
    else openEditor("decor");
  };
  $("#b-owner").onclick = () => {
    if (arranging) { setArranging(false); closePop(); }
    else if (editor.dataset.for === "owner") closeEditor();
    else openOwnerPanel();
  };
  // owner's key icon
  {
    const c = $("#b-owner canvas").getContext("2d");
    R(c, 1, 2, 4, 1, "#f4b41a");
    R(c, 0, 3, 1, 3, "#f4b41a");
    R(c, 5, 3, 1, 3, "#f4b41a");
    R(c, 1, 6, 4, 1, "#f4b41a");
    R(c, 6, 4, 5, 1, "#f4b41a");
    R(c, 8, 5, 1, 2, "#f4b41a");
    R(c, 10, 5, 1, 2, "#f4b41a");
  }
  // X login: guests tap to sign in, signed-in visitors see their picture and can sign out
  const xBtn = $("#b-x");
  {
    const c = xBtn.querySelector("canvas").getContext("2d");
    for (let i = 0; i < 9; i++) {
      R(c, 1 + i, 1 + i, 2, 1, INK);
      R(c, 9 - i, 1 + i, 1, 1, INK);
    }
  }
  function showLogin() {
    xBtn.hidden = !loginOn;
    if (xUser && xUser.avatar) xBtn.querySelector(".ico").innerHTML = `<img class="av" src="${esc(avatarSrc(xUser.avatar))}" alt="" />`;
    xBtn.querySelector(".lbl").textContent = xUser ? "账号" : "X 登录";
    xBtn.setAttribute("aria-label", xUser ? "@" + xUser.handle : "用 X 登录");
  }
  function openAccount() {
    closeEmotes();
    popFor = { kind: "account" };
    pop.innerHTML = `
      <div class="pop-head">
        <a class="who" href="https://x.com/${encodeURIComponent(xUser.handle)}" target="_blank" rel="noopener">
          ${xUser.avatar ? `<img class="av" src="${esc(avatarSrc(xUser.avatar))}" alt="" />` : ""}
          <span><b>${esc(xUser.name)}</b><br /><span class="muted">@${esc(xUser.handle)}</span></span></a>
        <span style="flex:1"></span>
        <button class="x-btn" data-a="close" aria-label="关闭">×</button>
      </div>
      <div class="row"><button class="cta light" data-a="logout">退出登录</button></div>`;
    pop.onclick = (e) => {
      const b = e.target.closest("[data-a]");
      if (!b) return;
      if (b.dataset.a === "close") closePop();
      else fetch("/auth/logout", { method: "POST" }).finally(() => location.reload());
    };
    const r = xBtn.getBoundingClientRect();
    placePanel(pop, r.left + r.width / 2, r.bottom);
  }
  xBtn.onclick = () => {
    if (!xUser) { location.href = "/auth/x"; return; }
    if (popFor && popFor.kind === "account") closePop();
    else openAccount();
  };

  // the bag: a second press closes it
  $("#b-bag").onclick = () => {
    if (editor.dataset.for === "bag" && editor.classList.contains("open")) closeEditor();
    else openBag();
  };
  $("#b-emote").onclick = (e) => {
    if (emotesEl.classList.contains("open")) { closeEmotes(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    openEmotes(r.left + r.width / 2, r.top);
  };

  // night mode button: a moon by day, a sun by night
  const nightBtn = $("#b-night");
  let shownNight = null;
  function syncNight() {
    const n = isNight();
    if (n === shownNight) return;
    shownNight = n;
    document.documentElement.classList.toggle("night", n);
    nightBtn.setAttribute("aria-label", n ? "白天模式" : "夜间模式");
    const c = nightBtn.querySelector("canvas").getContext("2d");
    c.clearRect(0, 0, 11, 11);
    if (n) {
      R(c, 3, 3, 5, 5, "#f4b41a");
      R(c, 4, 2, 3, 7, "#f4b41a");
      R(c, 2, 4, 7, 3, "#f4b41a");
      for (const [x, y] of [[5, 0], [5, 10], [0, 5], [10, 5], [1, 1], [9, 1], [1, 9], [9, 9]]) R(c, x, y, 1, 1, "#f4b41a");
    } else {
      R(c, 3, 1, 4, 1, "#26221e");
      R(c, 2, 2, 2, 7, "#26221e");
      R(c, 1, 3, 1, 5, "#26221e");
      R(c, 3, 9, 5, 1, "#26221e");
      R(c, 4, 8, 5, 1, "#26221e");
      R(c, 8, 7, 2, 1, "#26221e");
    }
  }
  nightBtn.onclick = () => {
    setNight(!isNight());
    tone(isNight() ? [523, 392] : [392, 523], 0.05);
  };

  // dock seedling icon
  {
    const c = $("#b-plant canvas").getContext("2d");
    R(c, 3, 7, 5, 4, "#c8643c");
    R(c, 2, 6, 7, 1, "#dc784b");
    R(c, 5, 2, 1, 4, "#4b8b3b");
    R(c, 3, 2, 2, 1, "#68b054");
    R(c, 6, 1, 2, 1, "#68b054");
    R(c, 4, 0, 1, 1, RED);
  }

  // ---------- overlay (bubbles & name tag) ----------
  const tagEl = document.createElement("div");
  tagEl.className = "tag";
  tagEl.style.display = "none";
  overlay.appendChild(tagEl);

  const placeBar = document.createElement("div");
  placeBar.id = "place-bar";
  placeBar.innerHTML = `<button class="dock-btn" aria-label="放这里">${ico("ok")}</button><button class="dock-btn" aria-label="不放了">${ico("no")}</button>`;
  overlay.appendChild(placeBar);
  const [okBtn, noBtn] = placeBar.children;
  okBtn.onclick = placeHere;
  noBtn.onclick = stopPlacing;

  function updateOverlay(now) {
    const sx = shell.clientWidth / W;
    const sy = shell.clientHeight / H;
    const gh = mode && mode.ghost;
    if (gh && lastPointerType !== "mouse" && !drag) {
      placeBar.style.display = "flex";
      okBtn.disabled = !gh.ok;
      okBtn.style.opacity = gh.ok ? "1" : "0.35";
      const left = Math.round(gh.x * sx - placeBar.offsetWidth / 2);
      placeBar.style.left = Math.max(4, Math.min(shell.clientWidth - placeBar.offsetWidth - 4, left)) + "px";
      placeBar.style.top = Math.round((gh.y - 26 + yOff) * sy - placeBar.offsetHeight - 6) + "px";
    } else {
      placeBar.style.display = "none";
    }
    for (const a of avatars.values()) {
      const show = a.bubble && now < a.bubbleUntil;
      if (show && !a.bubbleEl) {
        a.bubbleEl = document.createElement("div");
        a.bubbleEl.className = "bubble";
        overlay.appendChild(a.bubbleEl);
      }
      if (a.bubbleEl) {
        if (!show) {
          a.bubbleEl.remove();
          a.bubbleEl = null;
          continue;
        }
        if (a.bubbleEl.textContent !== a.bubble) a.bubbleEl.textContent = a.bubble;
        const top = (a.carry ? a.y - 46 : a.y - 24) + yOff;
        a.bubbleEl.style.left = Math.round(a.x * sx - a.bubbleEl.offsetWidth / 2) + "px";
        a.bubbleEl.style.top = Math.round(top * sy - a.bubbleEl.offsetHeight) + "px";
      }
    }
    // name tag under a person, or under a pot for whoever planted it
    let tagFor = null;
    if (hover && !mode && hover.kind === "avatar") tagFor = hover.a;
    else if (hover && !mode && hover.kind === "plant") tagFor = { ...hover.p, name: hover.p.plantedBy };
    else if (now < nameFlashUntil) tagFor = myAvatar();
    if (tagFor) {
      tagEl.style.display = "block";
      const charms = hover && hover.kind === "avatar" || tagFor === myAvatar() ? (tagFor.charms || []) : [];
      const html = (tagFor.avatar ? `<img class="av" src="${esc(avatarSrc(tagFor.avatar))}" alt="" />` : "") + esc(tagFor.name || "路人")
        + (charms.length && menu ? `<span class="tag-charms">${charms.map((k, i) => charmUrl(k) ? `<i style="--d:${i * 0.17}s"><img src="${charmUrl(k)}" alt="" /></i>` : "").join("")}</span>` : "");
      if (tagEl.dataset.html !== html) { tagEl.innerHTML = html; tagEl.dataset.html = html; }
      tagEl.style.left = Math.round(tagFor.x * sx - tagEl.offsetWidth / 2) + "px";
      tagEl.style.top = Math.round((tagFor.y + 3 + yOff) * sy) + "px";
    } else {
      tagEl.style.display = "none";
    }
  }

  function syncSize() {
    const r = shell.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nextH = Math.min(12 + MAX_STORIES * STORY_H + 32, Math.max(184, Math.round((W * r.height) / r.width)));
    const nextTopStory = Math.min(MAX_STORIES - 1, Math.max(1, Math.floor((nextH - 44) / STORY_H)));
    if (topStory !== nextTopStory) {
      topStory = nextTopStory;
      window.FlowerFeed?.renderFloors();
    }
    H = nextH;
    yOff = H - 184;
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
  }

  // the shop opens on the ground floor; on short screens you scroll up through the storeys
  const wrapEl = $(".wrap");
  let pinnedBottom = true;
  wrapEl.addEventListener("scroll", () => {
    pinnedBottom = wrapEl.scrollTop + wrapEl.clientHeight >= wrapEl.scrollHeight - 2;
    closePop();
    closeEmotes();
  }, { passive: true });
  const keepBottom = new ResizeObserver(() => { if (pinnedBottom) wrapEl.scrollTop = wrapEl.scrollHeight; });
  keepBottom.observe(shell);
  keepBottom.observe(wrapEl);

  // ---------- night ----------
  // dims everything already drawn, then lights each floor with a warm ceiling lamp
  function drawNight(now) {
    const roofY = 31 - yOff;
    g.save();
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(14, 18, 52, 0.55)";
    g.fillRect(0, roofY - 8, W, GY - roofY + 28); // the shop sign above the roof stays lit
    const glow = (cx, cy, top, bottom, radii) => {
      g.save();
      g.beginPath();
      g.rect(18, top, W - 36, bottom - top);
      g.clip();
      g.fillStyle = "rgba(255, 214, 150, 0.06)";
      // stepped pools, one whole scene pixel at a time, so the light stays pixel art
      for (const r of radii) {
        g.fillRect(cx - r, cy, r * 2, Math.min(bottom - cy, r));
        g.fillRect(cx - r + 4, cy, r * 2 - 8, Math.min(bottom - cy, r + 6));
      }
      g.restore();
    };
    // one lamp per floor, over the open room right of the stairs
    const lampX = Math.max(156, W - 110);
    for (let k = 0; k <= topStory; k++) {
      const fy = FLOOR_Y - k * STORY_H;
      const ceil = k === topStory ? roofY : fy - STORY_H + 3;
      glow(lampX, ceil, ceil, fy, [8, 18, 30, 44, 60]);
    }
    const lamps = lampOn ? shopLamps() : [];
    for (const L of lamps) {
      const fy = FLOOR_Y - L.k * STORY_H;
      glow(L.x, L.y, ceilingOf(L.k), fy, L.floor ? [4, 8, 13, 20] : [5, 10, 18, 30]);
      g.fillStyle = "rgba(255, 214, 150, 0.12)"; // a warm patch on the floor beneath
      g.fillRect(L.x - 9, fy - 1, 18, 1);
      g.fillRect(L.x - 6, fy - 2, 12, 1);
    }
    g.restore();
    // the ceiling lamps themselves stay bright
    for (let k = 0; k <= topStory; k++) {
      const fy = FLOOR_Y - k * STORY_H;
      const ceil = k === topStory ? roofY : fy - STORY_H + 3;
      R(g, lampX - 5, ceil, 11, 1, INK);
      R(g, lampX - 4, ceil + 1, 9, 2, "#fff3b0");
      R(g, lampX - 2, ceil + 1, 5, 1, "#ffffff");
    }
    // and so do the shades of the lamps that are on, with a halo round each bulb
    for (const L of lamps) {
      drawLampShade(L, true);
      lampHalo(L, 9, 0.4);
    }
  }

  // ---------- lamps ----------
  // The pendant (built-in or a painted copy) and the floor lamp (its drawing, or one redrawn from it) give
  // light while the lamps are on: a soft halo by day, and at night a pool of light and a shade that stays lit.
  const LAMP_RIM = 6; // the floor lamp's shade ends on this row of its 11 x 15 drawing
  let lampMask = null;
  function floorLampLike(art) {
    if (typeof art !== "string" || art.length < ART_LEN) return false;
    if (!lampMask) {
      const t = templates.find((t) => t.key === "lamp");
      if (!t) return false;
      lampMask = t.art;
    }
    let off = 0; // a recoloured or retouched lamp still counts, as long as it keeps the lamp's shape
    for (let i = 0; i < ART_LEN; i++) if ((art.charCodeAt(i) === 48) !== (lampMask.charCodeAt(i) === 48) && ++off > 8) return false;
    return true;
  }
  // every lamp in the shop: where its light comes from (x, y) and which floor it lights
  function shopLamps() {
    const out = [];
    const roofY = 31 - yOff;
    for (const p of shop.plants) {
      if (p.y - 16 < roofY) continue;
      const painted = p.kind === "furniture" && paintedFixtureKey(p.art);
      if (p.deco === "pendant" || painted === "pendant") out.push({ p, x: p.x, y: p.y - 1, k: storyOf(p.y), painted: !!painted });
      else if (!p.deco && !painted && p.kind === "furniture" && floorLampLike(p.art)) out.push({ p, x: p.x, y: p.y - ART_H + LAMP_RIM + 1, k: storyOf(p.y), floor: true });
    }
    return out;
  }
  // a round halo of warm light, solid in the middle and dotted at the edge, whole scene pixels only
  function lampHalo(L, rad, a) {
    g.save();
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) {
      const d2 = i * i + j * j;
      if (d2 > rad * rad || (d2 > (rad * rad) / 3 && (i + j) & 1)) continue;
      g.fillStyle = `rgba(255, 228, 160, ${(a * (1 - d2 / (rad * rad + 1))).toFixed(3)})`;
      g.fillRect(L.x + i, L.y + j, 1, 1);
    }
    g.restore();
  }
  // the lit shade and bulb, drawn over the night's shadow (warmer when `lit`)
  function drawLampShade(L, lit) {
    const p = L.p;
    if (L.floor) {
      const pal = drawingPalette(p.art, ART_LEN, PAL);
      const top = p.y - ART_H;
      for (let r = 0; r <= LAMP_RIM; r++) for (let c = 0; c < ART_W; c++) {
        const ch = p.art.charCodeAt(r * ART_W + c);
        if (ch === 48) continue;
        const idx = ch <= 57 ? ch - 48 : ch - 87;
        R(g, p.x - 5 + c, top + r, 1, 1, lit && idx !== 1 ? mixHex(pal[idx], "#fff3b0", 0.35) : pal[idx]);
      }
      R(g, p.x - 2, top + LAMP_RIM + 1, 5, 1, "#fff3b0"); // the bulb, under the rim
      R(g, p.x, top + LAMP_RIM + 1, 1, 1, "#ffffff");
    } else if (L.painted) {
      const s = paintedSprite(p, "pendant");
      g.drawImage(s, 0, s.height - 6, s.width, 6, p.x - (s.width >> 1), p.y - 6, s.width, 6);
      R(g, p.x - 1, p.y - 1, 3, 1, "#fff3b0");
    } else {
      R(g, p.x - 5, p.y - 5, 11, 4, INK);
      R(g, p.x - 4, p.y - 5, 9, 3, RED);
      R(g, p.x - 3, p.y - 5, 2, 1, "#ff6b6b");
      R(g, p.x - 1, p.y - 1, 3, 1, "#fff3b0");
      R(g, p.x, p.y - 1, 1, 1, "#ffffff");
    }
  }
  // by day: just the halo round each bulb that is on
  function drawLampsByDay() {
    if (!lampOn) return;
    for (const L of shopLamps()) {
      lampHalo(L, 6, 0.35);
      if (L.floor) R(g, L.x - 2, L.y, 5, 1, "#fff3b0");
    }
  }

  function setNight(on) {
    nightPref = on === clockNight() ? null : on; // back to following the clock when they agree
    store.set("fs_night", nightPref);
  }

  // ---------- main loop ----------
  let last = performance.now();
  function frame(now) {
    const realDt = Math.max(0, now - last);
    const dt = Math.min(100, realDt);
    last = now;
    syncSize();
    syncNight();
    updateAvatars(Math.min(5000, realDt)); // walking keeps real time even when frames are throttled
    const player = myAvatar();
    window.FlowerFeed?.setCurrentFloor(player ? storyOf(player.y) : null);

    g.clearRect(0, 0, W, H);
    g.save();
    g.translate(0, yOff);
    drawRoom(now);

    const roofY = 31 - yOff;
    const order = shop.plants
      .filter((p) => p.y - 16 >= roofY)
      .sort((a, b) => !!b.deco - !!a.deco || a.y - b.y || a.x - b.x); // built-in pieces behind the rest
    for (const p of order) { hangersFor(p); shelfUnder(p); }
    for (const p of order) {
      if (mode && mode.kind === "move" && mode.id === p.id) g.globalAlpha = 0.3;
      drawItem(g, p, p.y, now, false);
      drawBadge(p, p.y, p.avatar);
      g.globalAlpha = 1;
      const hov = hover && hover.kind === "plant" && hover.p.id === p.id;
      const sel = popFor && popFor.kind === "plant" && popFor.id === p.id;
      if (hov || sel) brackets(frameOf(p), sel ? RED : INK);
    }

    for (const a of avatars.values()) drawAvatar(a, now);
    if (isNight()) drawNight(now);
    else drawLampsByDay();
    drawWorld(now);
    drawGhost(now);
    drawFx();
    g.restore();
    drawSky(now, dt);
    updateOverlay(now);
    requestAnimationFrame(frame);
  }

  fetch("/api/templates").then((r) => r.json()).then((t) => { templates = t; }).catch(() => {});
  fetch("/api/drinks").then((r) => r.json()).then((d) => { menu = d; }).catch(() => {});
  fetch("/api/state").then((r) => r.json()).then((s) => { if (!me) applyState(s); }).catch(() => {});
  renderSill();
  if (location.hash === "#login-failed") {
    history.replaceState(null, "", location.pathname);
    tone([220], 0.06);
  }
  // find out who you are before walking in, so everyone sees your X name right away
  fetch("/api/me", { cache: "no-store" })
    .then((r) => r.json())
    .then((d) => {
      loginOn = !!d.login;
      xUser = d.user || null;
      if (xUser && !myName) {
        myName = xUser.name;
        store.set("fs_name", myName);
      }
      showLogin();
    })
    .catch(() => {})
    .finally(connect);
  requestAnimationFrame(frame);

  // on narrow screens the shop is wider than the viewport: start centred
  if (document.documentElement.scrollWidth > window.innerWidth) {
    window.scrollTo((document.documentElement.scrollWidth - window.innerWidth) / 2, 0);
  }
})();
