import { initFeed, handleFeed } from "./feed";
import {
  JellyError, handleJelly, initJellies, isTank, migrateLegacyJellies, migratedPlantIds, readJellies, seedShopJelly, tankBusy,
  tankCapacities, type Sql,
} from "./jellies";
import { ITEMS, ItemError, addItem, claimRequest, initItems, inventoryOf, itemOf, mergeInventory, validReq } from "./items";
import { DurableObject } from "cloudflare:workers";
import { ART_LEN, FIXTURES, KINDS, TEMPLATES, isFixture, isSeason, seasonAt, templateArt, type Kind } from "./templates";
import {
  CHARM_PAL, CHARM_RING, DRINKS, DRINK_CATS, SEED_PRICE, SHOW_MAX, cleanPerks, emptyPerks, greenhouseOpen, isDrink,
  seasonPlantable, type Perks,
} from "./perks";

export interface Env {
  FLOWER_SHOP: DurableObjectNamespace<FlowerShopDO>;
  ASSETS: Fetcher;
  // X (Twitter) OAuth 2.0 app; leave unset and the shop is guests-only
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  // which shop (Durable Object) to serve; change it to open a fresh, empty shop
  SHOP_ID?: string;
  // X handles (comma separated) that may change the shop's settings
  OWNER_X?: string;
}

interface XUser {
  id: string;
  handle: string;
  name: string;
  avatar: string;
}

type Status = "seed" | "sprout" | "bloom";

interface Plant {
  id: number;
  kind: Kind;
  deco: string; // a built-in piece (FIXTURES key), drawn by the client instead of `art`
  season: string; // a flower's season ("" for older hand-drawn ones, which grow anywhere)
  x: number;
  y: number;
  art: string;
  pot: number;
  status: Status;
  plantedBy: string;
  note: string;
  owner: string;
  handle: string;
  avatar: string;
  claimedBy: string;
  plantedAt: number;
  stageAt: number;
  water: number;
}

interface LedgerEntry {
  kind: "plant" | "water" | "claim" | "adopt" | "release";
  actor: string;
  target: string;
  at: number;
}

interface Peer {
  sid: string;
  owner: string;
  xid?: string;
  handle?: string;
  avatar?: string;
  xname?: string;
  isOwner?: boolean;
  name: string;
  look: number[];
  sprite?: string;
  x: number;
  y: number;
  ready: boolean;
  lastActAt: number;
  lastPlantAt: number;
  spawnWindow: number;
  spawnCount: number;
  charms?: string[]; // drink charms hung on their profile, shown to everyone
  lastBuyAt?: number;
}

// Pots go anywhere on the walls or floors of the multi-story shop.
// (x, y) is the centre of the pot's bottom edge in scene pixels, with 1F ground at FLOOR_Y = 172
// and each story rising by STORY_H = 70 px (1F: 172, 2F: 102, 3F: 32, 4F: -38, ...).
// The owner sets the house size: `floors` ordinary floors and `width` scene pixels wide (the right wall moves).
// The greenhouse, when there is one, is its own floor on top of them, so `stories` (all floors) = floors + 1.
// Keep this block identical to the one in public/app.js.
const FLOOR_Y = 172;
const STORY_H = 70;
const POT_W = 12;
const POT_H = 29;
const CEIL = 66; // a story's ceiling, above its floor
const MAX_PLANTS = 100;
interface House {
  floors: number; // ordinary floors, 1F upwards
  stories: number; // every floor of the house, the greenhouse included
  width: number;
  greenhouse: number; // the greenhouse floor (1 = 1F): always the top floor, stories; 0 = no greenhouse
  // each floor's window style, by floor number (1 = 1F); floors not listed keep the classic window
  windows: Record<string, WindowStyle>;
}
// "full": floor-length. A window keeps the same stored box whatever its floor's style, so a style
// changes how windows are drawn and nothing else: no item moves, disappears or ends up overlapping.
const WINDOW_STYLES = ["classic", "full"] as const;
type WindowStyle = (typeof WINDOW_STYLES)[number];
const winStyle = (house: House, k: number): WindowStyle => house.windows[k + 1] ?? "classic";
const HOUSE = { floors: 7, width: 320, maxStories: 12, minWidth: 200, maxWidth: 480 };
// the story (0 = 1F) the greenhouse uses: right above the ordinary floors, even while it is switched off
const greenhouseStory = (h: House) => h.floors;

// Everything in the shop is a box standing on (x, y), the centre of its bottom edge.
// Pots, jellyfish and drawn furniture are POT_W x POT_H; built-in pieces have their own size.
interface Spot {
  id?: number;
  kind: Kind;
  deco?: string;
  art?: string;
  x: number;
  y: number;
}
function sizeOf(p: Spot): { w: number; h: number; below: number; mount: string } {
  const key = p.deco || (p.kind === "furniture" && paintedFixtureKey(p.art));
  if (isFixture(key)) {
    const f = FIXTURES[key];
    return { w: f.w, h: f.h, below: f.below ?? 0, mount: f.mount };
  }
  return { w: POT_W, h: POT_H, below: 0, mount: p.kind === "furniture" ? "floor" : p.kind };
}
function boxOf(p: Spot) {
  const s = sizeOf(p);
  const l = p.x - (s.w >> 1);
  return { l, r: l + s.w, t: p.y - s.h, b: p.y + s.below };
}
// a pot or a tank standing on a window's sill
function onSill(p: Spot, win: Spot): boolean {
  const m = sizeOf(p).mount;
  if (win.deco !== "window" || (m !== "flower" && m !== "sill") || p.y !== win.y) return false;
  const a = boxOf(p);
  const w = boxOf(win);
  return a.l >= w.l + 2 && a.r <= w.r - 2;
}

// ---- floor-length windows and the ladder: one layout, worked out alike here and in public/app.js ----
// On a floor whose windows are floor-length, each window there is one big pane (about 70% of the wall),
// centred where the window is installed, from under the floor's plaque down to the floor; panes that would
// touch are one pane. The ladder up from a floor stands at STAIR_X unless that floor's glass takes the wall
// there; then it stands beside the glass, as close as it can. `full(k)`: story k has floor-length windows.
const STAIR_X = 123;
type Full = (k: number) => boolean;
const storyAt = (y: number) => Math.floor((FLOOR_Y - y) / STORY_H);
const fullOf = (house: House): Full => (k) => winStyle(house, k) === "full" && k + 1 !== house.greenhouse;
// [x0, x1): the glass of window `win`, in a house `w` wide (the casing reaches 8 px further each side)
function paneOf(win: Spot, w: number): [number, number] {
  const pw = Math.round(((w - 84) * 196) / 236);
  const x0 = Math.round(Math.min(w - 27 - pw, Math.max(27, win.x - pw / 2)));
  return [x0, x0 + pw];
}
function panesOn(k: number, list: Spot[], w: number, full: Full): [number, number][] {
  if (!full(k)) return [];
  const spans = list.filter((o) => o.deco === "window" && storyAt(o.y) === k).map((o) => paneOf(o, w)).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const sp of spans) {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1] + 18) last[1] = Math.max(last[1], sp[1]);
    else out.push([sp[0], sp[1]]);
  }
  return out;
}
// the x of the ladder from story k - 1 up to story k (its rails, newel post and trimmings: x - 12 .. x + 10)
function ladderAt(k: number, list: Spot[], w: number, full: Full): number {
  const panes = panesOn(k - 1, list, w, full);
  const free = (x: number) => x - 12 >= 20 && x + 10 <= w - 20 && panes.every(([a, b]) => x + 10 <= a - 9 || x - 12 >= b + 8);
  for (let dd = 0; dd < w; dd++) {
    if (free(STAIR_X - dd)) return STAIR_X - dd;
    if (free(STAIR_X + dd)) return STAIR_X + dd;
  }
  return STAIR_X;
}
// q in the way of window win's glass: something fixed to the wall in front of it, or another window whose
// glass would run into it. Pots and tanks may go in front: the client hangs them there in baskets.
function onGlass(q: Spot, win: Spot, w: number, full: Full): boolean {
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
const looseFrom = (win: Spot, q: Spot, full: Full) => win.deco === "window" && full(storyAt(win.y)) && sizeOf(q).mount !== "wall";
// a tank on the wall in front of floor-length glass (it hangs in a basket)
function overPane(p: Spot, list: Spot[], w: number, full: Full): boolean {
  const b = boxOf(p);
  return panesOn(storyAt(p.y), list, w, full).some(([x0, x1]) => b.l < x1 && b.r > x0);
}
// the ladders keep their column: the one in this room, up to the next floor, and the hole in this floor where
// the one from below comes up (only things low on the wall stand in its way). A floor-length window needn't
// keep clear: the ladder steps aside for it.
function clearOfLadders(p: Spot, others: Spot[], w: number, top: number, full: Full): boolean {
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

// flowers go on floors, sills and wall shelves; furniture stands on floors (or hangs where it belongs);
// jellyfish float in the air; nothing overlaps anything else
function spotAllowed(p: Spot, others: Spot[], house: House): boolean {
  const b = boxOf(p);
  const { h, mount } = sizeOf(p);
  if (b.l < 19 || b.r > house.width - 19 || p.y > FLOOR_Y) return false;
  const k = Math.floor((FLOOR_Y - p.y) / STORY_H);
  if (k < 0 || k >= house.stories) return false;
  const d = FLOOR_Y - k * STORY_H - p.y; // height of the item's bottom above story k's floor
  const sill = others.some((o) => o.id !== p.id && onSill(p, o));
  const full = fullOf(house);
  const wall = d >= 7 && d <= 44;
  const fits =
    mount === "floor" ? d === 0
    : mount === "sill" ? d === 0 || sill || (wall && overPane(p, others, house.width, full))
    : mount === "wall" ? d >= 2 && d + h <= CEIL
    : mount === "ceiling" ? d + h === CEIL
    : mount === "jelly" ? wall
    : d === 0 || sill || wall;
  if (!fits) return false;

  // the ladders between floors keep their column (lamps may hang above it)
  if (!clearOfLadders(p, others, house.width, house.stories - 1, full)) return false;

  // in front of floor-length glass nothing new is fixed to the wall, and windows' glass doesn't run together.
  // Things already there stay (the client hangs them from the window's head on cords); pots and tanks hang there
  // in baskets; things on the floor stand in front of it. The greenhouse is glass already.
  if (others.some((o) => onGlass(p, o, house.width, full) || onGlass(o, p, house.width, full))) return false;

  return !others.some((o) => {
    if (o.id === p.id || onSill(p, o) || onSill(o, p) || looseFrom(o, p, full) || looseFrom(p, o, full)) return false;
    const c = boxOf(o);
    return b.l < c.r && c.l < b.r && b.t < c.b && c.t < b.b;
  });
}
const STAGE_MS = 30_000;
const FLOOR_X0 = 24;
const floorX1 = (h: House) => h.width - 22;

// people stand on a floor inside the house
function clampPeer(peer: Peer, house: House) {
  peer.x = Math.round(Math.min(floorX1(house), Math.max(FLOOR_X0, peer.x)));
  const y = Math.min(FLOOR_Y, Math.max(FLOOR_Y - (house.stories - 1) * STORY_H, Math.round(peer.y)));
  peer.y = FLOOR_Y - Math.round((FLOOR_Y - y) / STORY_H) * STORY_H;
}
const ART_RE = /^[0-9a-f]+$/;

function cleanText(input: unknown, fallback: string, maxLen: number): string {
  if (typeof input !== "string") return fallback;
  const trimmed = input.replace(/[\u0000-\u001f<>]/g, " ").trim();
  if (!trimmed) return fallback;
  return Array.from(trimmed).slice(0, maxLen).join("");
}

function cleanLook(input: unknown): number[] {
  const arr = Array.isArray(input) ? input : [];
  return [0, 1, 2].map((i) => {
    const n = Number(arr[i]);
    return Number.isInteger(n) && n >= 0 && n < 8 ? n : 0;
  });
}

// a hand-drawn character: 13 x 20 pixels, one hex digit each (see CHAR_W / CHAR_H in public/app.js)
const CHAR_LEN = 13 * 20;
// Existing drawings use one hex digit per pixel. New drawings may append 15 RGB colors.
const PALETTE_HEX_LEN = 15 * 6;
function validDrawing(input: unknown, pixels: number, minFilled: number): input is string {
  if (typeof input !== "string" || (input.length !== pixels && input.length !== pixels + PALETTE_HEX_LEN) || !ART_RE.test(input)) return false;
  return Array.from(input.slice(0, pixels)).filter((ch) => ch !== "0").length >= minFilled;
}
function cleanSprite(input: unknown): string {
  return validDrawing(input, CHAR_LEN, 8) ? input : "";
}

// ---------- what visitors may add (set by the shop owner) ----------
interface KindRule {
  on: boolean; // visitors may add this kind at all
  draw: boolean; // visitors may draw their own instead of picking a preset
  only: string[] | null; // allowed presets; null = every preset
}
type ShopConfig = Record<Kind, KindRule> & { house: House };

function cleanHouse(input: unknown): House {
  const h = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const pick = (v: unknown, min: number, max: number, def: number, step: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n / step) * step)) : def;
  };
  const width = pick(h.width, HOUSE.minWidth, HOUSE.maxWidth, HOUSE.width, 10);
  let floors: number;
  let on: boolean;
  if (h.floors !== undefined) {
    on = h.greenhouse === true || Number(h.greenhouse) > 0;
    floors = pick(h.floors, on ? 1 : 2, HOUSE.maxStories - (on ? 1 : 0), HOUSE.floors, 1);
  } else if (h.stories !== undefined || h.greenhouse !== undefined) {
    // saved before the greenhouse became the top floor: `stories` floors, greenhouse = any floor number or 0
    const stories = pick(h.stories, 2, HOUSE.maxStories, HOUSE.floors + 1, 1);
    const g = pick(h.greenhouse, 0, stories, stories, 1);
    on = g > 0;
    // top floor: it stays where it is. A lower floor stays an ordinary room (its flowers stay put) and the
    // greenhouse gets a new floor on top, unless the house is already as tall as it can be.
    floors = !on ? stories : g === stories ? stories - 1 : Math.min(stories, HOUSE.maxStories - 1);
  } else {
    on = true;
    floors = HOUSE.floors;
  }
  const stories = floors + (on ? 1 : 0);
  const windows: Record<string, WindowStyle> = {};
  if (h.windows && typeof h.windows === "object") {
    for (const [k, v] of Object.entries(h.windows as Record<string, unknown>)) {
      const n = Number(k);
      if (Number.isInteger(n) && n >= 1 && n <= HOUSE.maxStories && v === "full") windows[n] = v;
    }
  }
  return { floors, stories, width, greenhouse: on ? stories : 0, windows };
}

// out-of-season flowers only grow in the greenhouse
function seasonOk(season: string, y: number, house: House, currentSeason: string): boolean {
  // Floors are 1-based here, matching the owner's greenhouse selector.
  return !season || season === currentSeason || Math.floor((FLOOR_Y - y) / STORY_H) + 1 === house.greenhouse;
}

function cleanConfig(input: unknown): ShopConfig {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, Partial<KindRule>>;
  const out = { house: cleanHouse((src as Record<string, unknown>).house) } as ShopConfig;
  for (const kind of KINDS) {
    const r = src[kind] && typeof src[kind] === "object" ? src[kind] : {};
    const keys = TEMPLATES.filter((t) => t.kind === kind).map((t) => t.key);
    out[kind] = {
      on: r.on !== false,
      draw: r.draw !== false,
      only: Array.isArray(r.only) ? keys.filter((k) => (r.only as unknown[]).includes(k)) : null,
    };
  }
  return out;
}

function isOwnerHandle(env: Env, handle: string | undefined): boolean {
  if (!handle) return false;
  const owners = (env.OWNER_X || "").split(/[\s,]+/).map((h) => h.replace(/^@/, "").toLowerCase()).filter(Boolean);
  return owners.includes(handle.toLowerCase());
}

function validArt(input: unknown): string | null {
  return validDrawing(input, ART_LEN, 3) ? input : null;
}

// Painted fixtures use their preset's exact dimensions and four RGBA bytes per pixel.
function paintedFixtureKey(art: unknown): string | null {
  if (typeof art !== "string") return null;
  const end = art.indexOf(":");
  if (end < 1) return null;
  const key = art.slice(0, end);
  return isFixture(key) ? key : null;
}
function validPaintedFixture(art: string, key: string): boolean {
  const f = FIXTURES[key];
  const bytes = f.w * (f.h + (f.below || 0)) * 4;
  const encoded = art.slice(key.length + 1);
  if (encoded.length !== 4 * Math.ceil(bytes / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
  try {
    const rgba = atob(encoded);
    if (rgba.length !== bytes) return false;
    let filled = 0;
    for (let i = 3; i < bytes; i += 4) if (rgba.charCodeAt(i) && ++filled === 3) return true;
  } catch { /* invalid base64 */ }
  return false;
}

async function ownerHash(vid: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("flower:" + vid));
  return Array.from(new Uint8Array(digest).slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
}

// the floor (1 = 1F) a spot is on
const floorAt = (y: number) => Math.floor((FLOOR_Y - y) / STORY_H) + 1;

function publicPeer(p: Peer) {
  return { sid: p.sid, name: p.name, look: p.look, x: p.x, y: p.y ?? FLOOR_Y, handle: p.handle ?? "", avatar: p.avatar ?? "", sprite: p.sprite ?? "", charms: p.charms ?? [] };
}

export class FlowerShopDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
      initFeed(this.ctx.storage.sql);
      initItems(this.jsql);
      // jellyfish live in tanks now: the old floating ones move in (or wait for a tank), once and losslessly
      initJellies(this.jsql);
      this.ctx.storage.transactionSync(() => {
        const all = this.readPlants(true);
        const tanks = all.filter((p) => isTank(p.deco));
        migrateLegacyJellies(this.jsql, all, tanks);
        seedShopJelly(this.jsql, tanks);
      });
    });
  }

  private sql<T extends Record<string, SqlStorageValue>>(query: string, ...args: SqlStorageValue[]) {
    return this.ctx.storage.sql.exec<T>(query, ...args);
  }

  private initSchema() {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS plants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        art TEXT NOT NULL,
        pot INTEGER NOT NULL,
        status TEXT NOT NULL,
        planted_by TEXT NOT NULL,
        note TEXT NOT NULL,
        owner TEXT NOT NULL,
        planted_at INTEGER NOT NULL,
        stage_at INTEGER NOT NULL,
        water INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        actor TEXT NOT NULL,
        target TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, val INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, val TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS perks (
        owner TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner TEXT NOT NULL,
        item TEXT NOT NULL,
        price INTEGER NOT NULL,
        paid INTEGER NOT NULL DEFAULT 0,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profiles (
        owner TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        look TEXT NOT NULL,
        sprite TEXT NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    // planter's X profile, empty for guests
    for (const col of ["x_handle", "x_avatar", "claimed_by", "deco", "season"]) {
      try {
        this.ctx.storage.sql.exec(`ALTER TABLE plants ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
      } catch {
        // column already there
      }
    }
    try {
      this.ctx.storage.sql.exec("ALTER TABLE plants ADD COLUMN kind TEXT NOT NULL DEFAULT 'flower'");
    } catch {
      // column already there
    }
    // a purchase of several (水母营养液 x 5) is one receipt
    try {
      this.ctx.storage.sql.exec("ALTER TABLE purchases ADD COLUMN qty INTEGER NOT NULL DEFAULT 1");
    } catch {
      // column already there
    }

    // the shop starts almost empty: three pots, the rest is for visitors
    const KEEP: Array<[number, number, string, number, Status, string]> = [
      [146, 138, "lily", 1, "bloom", "像水母一样漂呀漂"],
      [246, 172, "sunflower", 2, "bloom", "热乎乎的"],
      [74, 66, "dandelion", 0, "bloom", "吹一口气就飞走啦"],
    ];

    const seeded = this.sql<{ val: number }>("SELECT val FROM meta WHERE key = 'seeded'").toArray()[0];
    if (!seeded) {
      const now = Date.now();
      for (const [x, y, key, pot, status, note] of KEEP) {
        this.sql(
          `INSERT INTO plants (x, y, art, pot, status, planted_by, note, owner, planted_at, stage_at, water)
           VALUES (?, ?, ?, ?, ?, '店主', ?, '', ?, ?, ?)`,
          x, y, templateArt(key), pot, status, note, now, now, status === "bloom" ? 2 : 0
        );
      }
      this.sql(
        "INSERT OR REPLACE INTO meta (key, val) VALUES ('seeded', 1), ('thinned', 1), ('total_seeds', ?), ('total_claimed', 0)",
        KEEP.length
      );
    }

    // shops seeded with the old 35 starter pots: take back the shop owner's untouched ones
    const thinned = this.sql<{ val: number }>("SELECT val FROM meta WHERE key = 'thinned'").toArray()[0];
    if (!thinned) {
      for (const p of this.sql<{ id: number; x: number; y: number }>(
        "SELECT id, x, y FROM plants WHERE planted_by = '店主' AND owner = ''"
      ).toArray()) {
        if (!KEEP.some(([x, y]) => x === p.x && y === p.y)) this.sql("DELETE FROM plants WHERE id = ?", p.id);
      }
      this.sql("INSERT OR REPLACE INTO meta (key, val) VALUES ('thinned', 1)");
    }

    // the built-in pieces become furniture the owner can move or remove, starting where they were drawn
    const fixtures = this.sql<{ val: number }>("SELECT val FROM meta WHERE key = 'fixtures'").toArray()[0];
    if (!fixtures) {
      const now = Date.now();
      const put = (deco: string, x: number, y: number) =>
        this.sql(
          `INSERT INTO plants (kind, deco, x, y, art, pot, status, planted_by, note, owner, planted_at, stage_at, water)
           VALUES ('furniture', ?, ?, ?, '', 0, 'bloom', '', '', '', ?, ?, 0)`,
          deco, x, y, now, now
        );
      put("counter", 76, FLOOR_Y);
      put("poster", 70, 122);
      put("window", 74, 66);
      put("tank", 96, 66);
      put("board", 53, 94);
      put("clock", 97, 87);
      put("pendant", 114, 57);
      put("vine", 156, 55);
      put("vine", 242, 55);
      // a window on every floor above 2F, even ones the house doesn't have yet
      for (let k = 2; k < HOUSE.maxStories; k++) put("window", 74, FLOOR_Y - k * STORY_H - 36);
      this.sql("INSERT OR REPLACE INTO meta (key, val) VALUES ('fixtures', 1)");
    }

    // flowers planted before seasons existed: presets get their season, hand-drawn ones grow anywhere
    const seasons = this.sql<{ val: number }>("SELECT val FROM meta WHERE key = 'seasons'").toArray()[0];
    if (!seasons) {
      for (const t of TEMPLATES) {
        if (t.kind === "flower" && t.season) this.sql("UPDATE plants SET season = ? WHERE kind = 'flower' AND art = ? AND season = ''", t.season, t.art);
      }
      this.sql("INSERT OR REPLACE INTO meta (key, val) VALUES ('seasons', 1)");
    }
  }

  // ---------- state ----------

  // ---------- perks: drinks, charms, seed packs, greenhouse access ----------

  private readPerks(owner: string): Perks {
    if (!owner) return emptyPerks();
    const row = this.sql<{ data: string }>("SELECT data FROM perks WHERE owner = ?", owner).toArray()[0];
    try {
      return cleanPerks(row ? JSON.parse(row.data) : null);
    } catch {
      return emptyPerks();
    }
  }

  private writePerks(owner: string, perks: Perks) {
    this.sql(
      "INSERT INTO perks (owner, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
      owner, JSON.stringify(cleanPerks(perks)), Date.now()
    );
  }

  // a guest who signs in brings what they bought in this browser to the account
  private mergePerks(from: string, to: string) {
    if (!from || from === to) return;
    const row = this.sql("SELECT owner FROM perks WHERE owner = ?", from).toArray()[0];
    if (!row) return;
    const a = this.readPerks(from);
    const b = this.readPerks(to);
    const charms = { ...b.charms };
    for (const [k, n] of Object.entries(a.charms)) charms[k] = (charms[k] || 0) + n;
    this.writePerks(to, cleanPerks({
      purchases: a.purchases + b.purchases,
      seeds: [...new Set([...b.seeds, ...a.seeds])],
      charms,
      shown: [...b.shown, ...a.shown],
      granted: a.granted || b.granted,
    }));
    this.sql("DELETE FROM perks WHERE owner = ?", from);
    this.sql("UPDATE purchases SET owner = ? WHERE owner = ?", to, from);
    mergeInventory(this.jsql, from, to);
  }

  // what the page needs to know about its own perks
  private perksView(peer: Peer) {
    const p = this.readPerks(peer.owner);
    // `items`: the consumables in their bag (src/items.ts); charms and seeds are the perks themselves
    return { ...p, greenhouse: greenhouseOpen(p, !!peer.isOwner), items: inventoryOf(this.jsql, peer.owner) };
  }

  // tell every socket of this owner (other tabs, other devices) what they have now, and everyone their charms
  private sendPerks(owner: string, extra: Record<string, unknown> = {}, only?: WebSocket) {
    if (!owner) return;
    const shown = this.readPerks(owner).shown;
    for (const s of this.ctx.getWebSockets()) {
      const o = s.deserializeAttachment() as Peer | null;
      if (!o || !o.ready || o.owner !== owner) continue;
      const changedCharms = (o.charms ?? []).join() !== shown.join();
      if (changedCharms) {
        o.charms = shown;
        s.serializeAttachment(o);
        this.broadcast({ type: "peer", peer: publicPeer(o) }, s);
      }
      try {
        s.send(JSON.stringify({ type: "perks", perks: this.perksView(o), ...(s === only ? extra : {}) }));
      } catch {
        // closing
      }
    }
  }

  private handleBuy(ws: WebSocket, peer: Peer, data: Record<string, unknown>) {
    if (!peer.owner) return this.fail(ws, "owner");
    const now = Date.now();
    if (now - (peer.lastBuyAt ?? 0) < 500) return this.fail(ws, "slow");
    peer.lastBuyAt = now;
    ws.serializeAttachment(peer);
    const item = typeof data.item === "string" ? data.item : "";
    const [what, key] = item.split(":");
    const perks = this.readPerks(peer.owner);
    const wasOpen = greenhouseOpen(perks, !!peer.isOwner);
    let price = 0;
    let bought: Record<string, unknown>;
    if (what === "item") {
      // counter goods that go into the bag, several at a time; `req` makes a repeated request count once
      const it = itemOf(key);
      if (!it) return this.fail(ws, "item");
      const qty = Number(data.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > it.buyMax) return this.fail(ws, "qty");
      if (!validReq(data.req)) return this.fail(ws, "req");
      try {
        const done = this.ctx.storage.transactionSync(() => {
          if (!claimRequest(this.jsql, peer.owner, data.req as string, now)) return false;
          addItem(this.jsql, peer.owner, it.key, qty);
          perks.purchases += 1;
          this.writePerks(peer.owner, perks);
          this.sql("INSERT INTO purchases (owner, item, price, paid, at, qty) VALUES (?, ?, ?, 0, ?, ?)", peer.owner, item, it.price * qty, now, qty);
          return true;
        });
        if (!done) return this.sendPerks(peer.owner, {}, ws); // already bought: just say what they have
      } catch (error) {
        if (error instanceof ItemError) return this.fail(ws, error.message);
        throw error;
      }
      return this.sendPerks(peer.owner, { bought: { kind: "item", key: it.key, qty }, greenhouseNow: !wasOpen && greenhouseOpen(perks, !!peer.isOwner) }, ws);
    }
    if (what === "drink" && isDrink(key)) {
      price = DRINKS.find((d) => d.key === key)!.price;
      const first = !perks.charms[key];
      perks.charms[key] = (perks.charms[key] || 0) + 1;
      // a new charm goes up on the profile straight away while there is room
      if (first && perks.shown.length < SHOW_MAX) perks.shown.push(key);
      bought = { kind: "drink", key, first };
    } else if (what === "seeds" && isSeason(key)) {
      if (perks.seeds.includes(key)) return this.fail(ws, "have");
      price = SEED_PRICE;
      perks.seeds.push(key);
      bought = { kind: "seeds", key };
    } else {
      return this.fail(ws, "item");
    }
    perks.purchases += 1;
    this.writePerks(peer.owner, perks);
    // a receipt for each purchase; `paid` stays 0 while everything is free
    this.sql("INSERT INTO purchases (owner, item, price, paid, at) VALUES (?, ?, ?, 0, ?)", peer.owner, item, price, now);
    this.sendPerks(peer.owner, { bought, greenhouseNow: !wasOpen && greenhouseOpen(perks, !!peer.isOwner) }, ws);
  }

  // the owner sees which visitors in the shop can use the greenhouse, and lets people in or out
  private sendGrants(ws: WebSocket) {
    const list = this.ctx.getWebSockets()
      .map((s) => s.deserializeAttachment() as Peer | null)
      .filter((o): o is Peer => !!o && o.ready && !!o.owner)
      .map((o) => {
        const p = this.readPerks(o.owner);
        return { sid: o.sid, name: o.name, granted: p.granted, bought: p.purchases > 0, owner: !!o.isOwner };
      });
    ws.send(JSON.stringify({ type: "grants", list }));
  }

  private get jsql(): Sql {
    return this.ctx.storage.sql as unknown as Sql;
  }

  // every piece in the shop; the floating jellyfish that now live in tanks stay stored but are left out
  // unless `all` is asked for (see src/jellies.ts)
  private readPlants(all = false): Plant[] {
    const moved = all ? null : migratedPlantIds(this.jsql);
    return this.sql<Record<string, SqlStorageValue>>("SELECT * FROM plants ORDER BY id ASC")
      .toArray()
      .filter((r) => !moved || !moved.has(r.id as number))
      .map((r) => ({
        id: r.id as number,
        kind: ((r.kind as string) || "flower") as Kind,
        deco: (r.deco as string) || "",
        season: (r.season as string) || "",
        x: r.x as number,
        y: r.y as number,
        art: r.art as string,
        pot: r.pot as number,
        status: r.status as Status,
        plantedBy: r.planted_by as string,
        note: r.note as string,
        owner: r.owner as string,
        handle: (r.x_handle as string) || "",
        avatar: (r.x_avatar as string) || "",
        claimedBy: (r.claimed_by as string) || "",
        plantedAt: r.planted_at as number,
        stageAt: r.stage_at as number,
        water: r.water as number,
      }));
  }

  // trade everything on story a (0 = 1F) for everything on story b, keeping each item's place in its room
  private swapStories(a: number, b: number) {
    if (a === b) return;
    const d = (b - a) * STORY_H;
    for (const r of this.sql<{ id: number; y: number }>("SELECT id, y FROM plants").toArray()) {
      const k = Math.floor((FLOOR_Y - r.y) / STORY_H);
      if (k === a) this.sql("UPDATE plants SET y = ? WHERE id = ?", r.y - d, r.id);
      else if (k === b) this.sql("UPDATE plants SET y = ? WHERE id = ?", r.y + d, r.id);
    }
  }

  private readConfig(): ShopConfig {
    const row = this.sql<{ val: string }>("SELECT val FROM settings WHERE key = 'config'").toArray()[0];
    try {
      return cleanConfig(row ? JSON.parse(row.val) : {});
    } catch {
      return cleanConfig({});
    }
  }

  private readState() {
    const ledger = this.sql<Record<string, SqlStorageValue>>(
      "SELECT kind, actor, target, at FROM ledger ORDER BY id DESC LIMIT 14"
    ).toArray() as unknown as LedgerEntry[];
    const meta = new Map(
      this.sql<{ key: string; val: number }>("SELECT key, val FROM meta").toArray().map((m) => [m.key, m.val])
    );
    const plants = this.readPlants();
    return {
      plants,
      jellies: readJellies(this.jsql),
      tanks: tankCapacities(this.jsql, plants.filter((p) => isTank(p.deco))),
      ledger,
      stats: {
        seeds: meta.get("total_seeds") ?? 0,
        claimed: meta.get("total_claimed") ?? 0,
        online: this.ctx.getWebSockets().length,
      },
      config: this.readConfig(),
      serverTime: Date.now(),
    };
  }

  private addLedger(kind: LedgerEntry["kind"], actor: string, target: string) {
    this.sql("INSERT INTO ledger (kind, actor, target, at) VALUES (?, ?, ?, ?)", kind, actor, target, Date.now());
    this.sql("DELETE FROM ledger WHERE id NOT IN (SELECT id FROM ledger ORDER BY id DESC LIMIT 40)");
  }

  // ---------- growth ----------

  private advanceGrowth(): boolean {
    const now = Date.now();
    const rows = this.sql<{ id: number; status: Status; stage_at: number }>(
      "SELECT id, status, stage_at FROM plants WHERE status != 'bloom'"
    ).toArray();
    let changed = false;
    for (const r of rows) {
      let status = r.status;
      let at = r.stage_at;
      while (status !== "bloom" && now - at >= STAGE_MS) {
        status = status === "seed" ? "sprout" : "bloom";
        at += STAGE_MS;
      }
      if (status !== r.status) {
        this.sql("UPDATE plants SET status = ?, stage_at = ? WHERE id = ?", status, at, r.id);
        changed = true;
      }
    }
    return changed;
  }

  private async scheduleGrowth() {
    const row = this.sql<{ next: number | null }>(
      "SELECT MIN(stage_at) AS next FROM plants WHERE status != 'bloom'"
    ).one();
    if (row.next !== null) {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, row.next + STAGE_MS + 100));
    }
  }

  async alarm(): Promise<void> {
    if (this.advanceGrowth()) this.broadcast({ type: "state", state: this.readState() });
    await this.scheduleGrowth();
  }

  // ---------- placement ----------

  private resolveSpot(xIn: unknown, yIn: unknown, item: Omit<Spot, "x" | "y">): { x: number; y: number } | null {
    const x = Number(xIn);
    const y = Number(yIn);
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    return spotAllowed({ ...item, x, y }, this.readPlants(), this.readConfig().house) ? { x, y } : null;
  }

  // ---------- actions ----------

  private async handleAction(ws: WebSocket, peer: Peer, data: Record<string, unknown>) {
    const now = Date.now();
    // Use server time in the visitor's timezone; never trust a client-supplied date.
    const offset = data.timezoneOffset;
    const timezoneOffset = typeof offset === "number" && Number.isInteger(offset) && offset >= -840 && offset <= 720 ? offset : 0;
    const currentSeason = seasonAt(now, timezoneOffset);
    if (now - peer.lastActAt < 600) return this.fail(ws, "slow");
    peer.lastActAt = now;
    this.advanceGrowth();

    const id = Number(data.id);
    const plant = Number.isInteger(id)
      ? this.readPlants().find((p) => p.id === id)
      : undefined;

    let event: Record<string, unknown> | null = null;

    if (data.type === "plant") {
      if (now - peer.lastPlantAt < 4000) return this.fail(ws, "slow");
      const deco = isFixture(data.deco) ? data.deco : "";
      const kind = deco ? "furniture" : (KINDS as readonly string[]).includes(data.kind as string) ? (data.kind as Kind) : "flower";
      // jellyfish are adopted into a tank now ({ type: "jelly", op: "adopt" }), not put in the air
      if (kind === "jelly") return this.fail(ws, "jelly");
      // the owner may add anything; visitors follow the owner's settings
      const rule = peer.isOwner ? { on: true, draw: true, only: null } : this.readConfig()[kind];
      if (!rule.on) return this.fail(ws, "off");
      let art = "";
      const paintedKey = kind === "furniture" && paintedFixtureKey(data.art);
      if (deco) {
        if (rule.only && !rule.only.includes(deco)) return this.fail(ws, "art");
      } else if (paintedKey && typeof data.art === "string") {
        if (!rule.draw || (rule.only && !rule.only.includes(paintedKey)) || !validPaintedFixture(data.art, paintedKey)) return this.fail(ws, "art");
        art = data.art;
      } else {
        art = validArt(data.art) ?? "";
        if (!art) return this.fail(ws, "art");
        // without drawing, only the owner's allowed presets
        if (!rule.draw && !TEMPLATES.some((t) => t.kind === kind && t.art === art && (!rule.only || rule.only.includes(t.key)))) {
          return this.fail(ws, "art");
        }
      }
      const spot = this.resolveSpot(data.x, data.y, { kind, deco, art });
      if (!spot) return this.fail(ws, "spot");
      // a preset's season is its own; a hand-drawn flower takes the season its planter tagged it with
      const preset = kind === "flower" ? TEMPLATES.find((t) => t.kind === "flower" && t.art === art) : undefined;
      if (kind === "flower" && !preset && !isSeason(data.season)) return this.fail(ws, "season-tag");
      const season = kind !== "flower" ? "" : preset?.season ?? String(data.season);
      const house = this.readConfig().house;
      if (kind === "flower") {
        const perks = this.readPerks(peer.owner);
        // flowers on the greenhouse floor need the greenhouse open; other seasons also need their seed pack
        if (house.greenhouse && floorAt(spot.y) === house.greenhouse && !greenhouseOpen(perks, !!peer.isOwner)) return this.fail(ws, "greenhouse");
        if (!seasonPlantable(perks, !!peer.isOwner, season, currentSeason)) return this.fail(ws, "seeds");
      }
      if (!seasonOk(season, spot.y, house, currentSeason)) return this.fail(ws, "season");
      const pot = kind === "flower" && Number.isInteger(Number(data.pot)) ? Math.min(3, Math.max(0, Number(data.pot))) : 0;
      const note = cleanText(data.note, "", 24);

      // jellyfish rows kept from before tanks (now in jellies) don't take up room in the shop
      const COUNT_SHOWN = "SELECT COUNT(*) AS cnt FROM plants WHERE id NOT IN (SELECT legacy_plant_id FROM jellies WHERE legacy_plant_id IS NOT NULL)";
      const count = this.sql<{ cnt: number }>(COUNT_SHOWN).one().cnt;
      if (count >= MAX_PLANTS) {
        // The shop cat takes home the oldest unclaimed bloom to make room.
        this.sql(
          "DELETE FROM plants WHERE id = (SELECT id FROM plants WHERE kind = 'flower' AND status = 'bloom' ORDER BY planted_at ASC LIMIT 1)"
        );
        if (this.sql<{ cnt: number }>(COUNT_SHOWN).one().cnt >= MAX_PLANTS) {
          return this.fail(ws, "full");
        }
      }

      const newId = this.sql<{ id: number }>(
        `INSERT INTO plants (kind, deco, season, x, y, art, pot, status, planted_by, note, owner, planted_at, stage_at, water, x_handle, x_avatar)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?) RETURNING id`,
        kind, deco, season, spot.x, spot.y, art, pot, kind === "flower" ? "seed" : "bloom", peer.name, note, peer.owner, now, now,
        peer.handle ?? "", peer.avatar ?? ""
      ).one().id;
      if (kind === "flower") this.sql("UPDATE meta SET val = val + 1 WHERE key = 'total_seeds'");
      this.addLedger("plant", peer.name, kind === "flower" ? "" : kind);
      peer.lastPlantAt = now;
      event = { kind: "plant", actor: peer.sid, id: newId };
    } else if (data.type === "water") {
      if (!plant) return this.fail(ws, "gone");
      if (plant.kind !== "flower") return this.fail(ws, "kind");
      const next: Status = plant.status === "seed" ? "sprout" : "bloom";
      this.sql(
        "UPDATE plants SET status = ?, stage_at = ?, water = water + 1 WHERE id = ?",
        next, plant.status === "bloom" ? plant.stageAt : now, plant.id
      );
      this.addLedger("water", peer.name, plant.plantedBy);
      event = { kind: "water", actor: peer.sid, id: plant.id };
    } else if (data.type === "claim") {
      if (!plant) return this.fail(ws, "gone");
      if (plant.kind !== "flower") return this.fail(ws, "kind");
      if (plant.status !== "bloom") return this.fail(ws, "notyet");
      // a flower can be claimed once; it stays in the shop and becomes the claimer's to move
      if (plant.claimedBy || !peer.owner || plant.owner === peer.owner) return this.fail(ws, "taken");
      this.sql("UPDATE plants SET owner = ?, claimed_by = ? WHERE id = ?", peer.owner, peer.name, plant.id);
      this.sql("UPDATE meta SET val = val + 1 WHERE key = 'total_claimed'");
      this.addLedger("claim", peer.name, plant.plantedBy);
      const { owner: _owner, ...shareable } = plant;
      event = { kind: "claim", actor: peer.sid, id: plant.id, plant: shareable };
    } else if (data.type === "relocate") {
      if (!plant) return this.fail(ws, "gone");
      // your own things, and for the shop owner any furniture
      const mine = !!peer.owner && plant.owner === peer.owner;
      if (!mine && !peer.isOwner) return this.fail(ws, "owner");
      const spot = this.resolveSpot(data.x, data.y, plant);
      if (!spot) return this.fail(ws, "spot");
      const house = this.readConfig().house;
      if (plant.kind === "flower" && house.greenhouse && floorAt(spot.y) === house.greenhouse && floorAt(plant.y) !== house.greenhouse
        && !greenhouseOpen(this.readPerks(peer.owner), !!peer.isOwner)) return this.fail(ws, "greenhouse");
      if (plant.kind === "flower" && !seasonOk(plant.season, spot.y, house, currentSeason)) return this.fail(ws, "season");
      this.sql("UPDATE plants SET x = ?, y = ? WHERE id = ?", spot.x, spot.y, plant.id);
      event = { kind: "relocate", actor: peer.sid, id: plant.id };
    } else if (data.type === "remove") {
      // the shop owner can take away any furniture, built-in pieces included
      if (!plant) return this.fail(ws, "gone");
      const mine = !!peer.owner && plant.owner === peer.owner;
      if (!mine && !peer.isOwner) return this.fail(ws, "owner");
      // a tank with jellyfish in it stays until they have moved to another tank
      if (isTank(plant.deco) && tankBusy(this.jsql, plant.id)) return this.fail(ws, "tank-busy");
      this.sql("DELETE FROM plants WHERE id = ?", plant.id);
      event = { kind: "remove", actor: peer.sid, id: plant.id };
    }

    ws.serializeAttachment(peer);
    if (!event) return;
    await this.scheduleGrowth();
    this.broadcast({ type: "state", state: this.readState(), event });
  }

  private fail(ws: WebSocket, code: string) {
    ws.send(JSON.stringify({ type: "error", code }));
  }

  // ---------- sockets ----------

  private broadcast(msg: Record<string, unknown>, exclude?: WebSocket) {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(raw);
      } catch {
        // socket already closing
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { 0: client, 1: server } = new WebSocketPair();
      const peer: Peer = {
        sid: crypto.randomUUID().slice(0, 8),
        owner: "",
        name: "路人",
        look: [0, 0, 0],
        x: 28,
        y: FLOOR_Y,
        ready: false,
        lastActAt: 0,
        lastPlantAt: 0,
        spawnWindow: 0,
        spawnCount: 0,
      };
      // the worker vouches for the signed-in X user; nobody else can set this header
      try {
        const h = request.headers.get("X-Shop-User");
        const u = h ? (JSON.parse(decodeURIComponent(h)) as XUser) : null;
        if (u) Object.assign(peer, { xid: u.id, handle: u.handle, avatar: u.avatar, xname: u.name, isOwner: isOwnerHandle(this.env, u.handle) });
      } catch {
        // treat as a guest
      }
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(peer);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/api/state") {
      this.advanceGrowth();
      await this.scheduleGrowth();
      return Response.json(this.readState());
    }

    return new Response("Not Found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // The largest native drawing is the 78×50 counter (20,800 base64 characters).
    if (typeof message !== "string" || message.length > 22000) return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(message);
      if (message.length > 2048 && !(data?.type === "plant" && data.kind === "furniture" && paintedFixtureKey(data.art))) return;
    } catch {
      return;
    }
    const peer = ws.deserializeAttachment() as Peer | null;
    if (!peer) return;

    switch (data.type) {
      case "feed": {
        if (!peer.ready || typeof data.req !== "string" || data.req.length > 64) return;
        try {
          const result = this.ctx.storage.transactionSync(() =>
            handleFeed(this.ctx.storage.sql, peer, data, () => this.readPlants(), (owner) => this.readPerks(owner).shown));
          ws.send(JSON.stringify({ type: "feed-result", req: data.req, ...result }));
          if (data.op !== "list" && data.op !== "profile") this.broadcast({ type: "feed-update", op: data.op }, ws);
        } catch (error) {
          ws.send(JSON.stringify({ type: "feed-result", req: data.req, error: error instanceof Error ? error.message : "操作失败" }));
        }
        return;
      }
      case "hello": {
        const guestOwner =
          typeof data.vid === "string" && !data.vid.startsWith("x:") && data.vid.length >= 8 && data.vid.length <= 64 ? await ownerHash(data.vid) : "";
        peer.owner = guestOwner;
        if (peer.xid) {
          // signed in: pots follow the X account across devices, and pots planted
          // as a guest in this browser become the account's too
          peer.owner = await ownerHash("x:" + peer.xid);
          let moved = 0;
          if (guestOwner) this.mergePerks(guestOwner, peer.owner);
          if (guestOwner) {
            moved = this.sql(
              "UPDATE plants SET owner = ?, planted_by = CASE WHEN planted_by = '路人' AND claimed_by = '' THEN ? ELSE planted_by END WHERE owner = ?",
              peer.owner, peer.xname || peer.handle || "路人", guestOwner
            ).rowsWritten;
          }
          const refreshed = this.sql(
            "UPDATE plants SET x_handle = ?, x_avatar = ? WHERE owner = ? AND claimed_by = '' AND (x_handle != ? OR x_avatar != ?)",
            peer.handle ?? "", peer.avatar ?? "", peer.owner, peer.handle ?? "", peer.avatar ?? ""
          ).rowsWritten;
          if (moved || refreshed) this.broadcast({ type: "state", state: this.readState() }, ws);
        }
        peer.name = cleanText(data.name, "路人", 12);
        peer.look = cleanLook(data.look);
        peer.sprite = cleanSprite(data.sprite);
        // returning visitors come back to where they last stood
        const hx = Number(data.x);
        const hy = Number(data.y);
        if (Number.isFinite(hx) && Number.isFinite(hy)) {
          peer.x = hx;
          peer.y = hy;
        }
        // signed in: the character lives with the X account, so every device shows the same one
        let synced = false;
        if (peer.xid) {
          const saved = this.sql("SELECT name, look, sprite, x, y FROM profiles WHERE owner = ?", peer.owner).toArray()[0];
          if (saved) {
            peer.name = cleanText(saved.name, peer.name, 12);
            try {
              peer.look = cleanLook(JSON.parse(saved.look as string));
            } catch {
              // keep this device's look
            }
            peer.sprite = cleanSprite(saved.sprite);
            peer.x = saved.x as number;
            peer.y = saved.y as number;
          } else {
            this.saveProfile(peer);
          }
          synced = true;
        }
        clampPeer(peer, this.readConfig().house);
        peer.charms = this.readPerks(peer.owner).shown;
        peer.ready = true;
        ws.serializeAttachment(peer);
        this.advanceGrowth();
        await this.scheduleGrowth();
        const peers = this.ctx
          .getWebSockets()
          .filter((s) => s !== ws)
          .map((s) => s.deserializeAttachment() as Peer | null)
          .filter((p): p is Peer => !!p && p.ready)
          .map(publicPeer);
        ws.send(
          JSON.stringify({
            type: "welcome",
            you: { ...publicPeer(peer), owner: peer.owner, synced, isOwner: !!peer.isOwner },
            perks: this.perksView(peer),
            peers,
            state: this.readState(),
          })
        );
        this.broadcast({ type: "peer", peer: publicPeer(peer) }, ws);
        return;
      }
      case "profile": {
        peer.name = cleanText(data.name, peer.name, 12);
        peer.look = cleanLook(data.look ?? peer.look);
        if (data.sprite !== undefined) peer.sprite = cleanSprite(data.sprite);
        ws.serializeAttachment(peer);
        this.broadcast({ type: "peer", peer: publicPeer(peer) }, ws);
        if (peer.xid) {
          this.saveProfile(peer);
          // the same account open elsewhere picks up the change too
          const self = JSON.stringify({ type: "self", name: peer.name, look: peer.look, sprite: peer.sprite ?? "" });
          for (const s of this.ctx.getWebSockets()) {
            if (s === ws) continue;
            const o = s.deserializeAttachment() as Peer | null;
            if (o && o.ready && o.xid === peer.xid) {
              Object.assign(o, { name: peer.name, look: peer.look, sprite: peer.sprite });
              s.serializeAttachment(o);
              try {
                s.send(self);
              } catch {
                // closing
              }
            }
          }
        }
        return;
      }
      case "move": {
        const x = Number(data.x);
        if (!Number.isFinite(x)) return;
        const house = this.readConfig().house;
        peer.x = Math.round(Math.min(floorX1(house), Math.max(FLOOR_X0, x)));
        if (Number.isFinite(Number(data.y))) {
          const y = Math.round(Number(data.y));
          peer.y = Math.min(FLOOR_Y, Math.max(FLOOR_Y - (house.stories - 1) * STORY_H, y));
        }
        ws.serializeAttachment(peer);
        this.broadcast({ type: "move", sid: peer.sid, x: peer.x, y: peer.y ?? FLOOR_Y }, ws);
        return;
      }
      case "emote": {
        const e = Number(data.e);
        if (!Number.isInteger(e) || e < 0 || e > 15) return;
        this.broadcast({ type: "emote", sid: peer.sid, e }, ws);
        return;
      }
      case "poke": {
        if (typeof data.to !== "string" || data.to.length > 16) return;
        this.broadcast({ type: "poke", from: peer.sid, to: data.to }, ws);
        return;
      }
      case "spawn": {
        // Butterflies / gliders released on the blank page around the shop. Ephemeral, not stored.
        const now = Date.now();
        if (now - peer.spawnWindow > 1000) {
          peer.spawnWindow = now;
          peer.spawnCount = 0;
        }
        if (++peer.spawnCount > 5) return;
        ws.serializeAttachment(peer);
        const x = Number(data.x);
        const y = Number(data.y);
        const c = Number(data.c);
        const d = Number(data.d);
        if (![x, y].every((v) => Number.isFinite(v) && Math.abs(v) < 4000)) return;
        if (!Number.isInteger(c) || c < 0 || c > 15 || !Number.isInteger(d) || d < 0 || d > 3) return;
        this.broadcast(
          { type: "spawn", kind: data.kind === "g" ? "g" : "b", x: Math.round(x), y: Math.round(y), c, d },
          ws
        );
        return;
      }
      case "plant":
      case "water":
      case "claim":
      case "relocate":
      case "remove":
        await this.handleAction(ws, peer, data);
        return;
      case "buy":
        this.handleBuy(ws, peer, data);
        return;
      case "charms": {
        // choose which charms hang on your profile
        if (!peer.owner || !Array.isArray(data.shown)) return;
        if (Date.now() - (peer.lastBuyAt ?? 0) < 300) return this.fail(ws, "slow");
        peer.lastBuyAt = Date.now();
        ws.serializeAttachment(peer);
        const perks = this.readPerks(peer.owner);
        perks.shown = data.shown.slice(0, 20) as string[];
        this.writePerks(peer.owner, perks);
        this.sendPerks(peer.owner);
        return;
      }
      case "grants":
        if (!peer.isOwner) return this.fail(ws, "owner");
        this.sendGrants(ws);
        return;
      case "grant": {
        if (!peer.isOwner) return this.fail(ws, "owner");
        const target = this.ctx.getWebSockets()
          .map((s) => s.deserializeAttachment() as Peer | null)
          .find((o) => !!o && o.ready && o.sid === data.sid && !!o.owner);
        if (!target) return this.fail(ws, "gone");
        const perks = this.readPerks(target.owner);
        perks.granted = !!data.on;
        this.writePerks(target.owner, perks);
        this.sendPerks(target.owner);
        this.sendGrants(ws);
        return;
      }
      case "config": {
        if (!peer.isOwner) return this.fail(ws, "owner");
        const config = cleanConfig(data.config);
        const before = this.readConfig().house;
        this.ctx.storage.transactionSync(() => {
          // more or fewer ordinary floors: the greenhouse floor swaps places with the floor at its new height,
          // so its flowers move up or down with it and nothing is lost or lands on top of something else
          this.swapStories(greenhouseStory(before), greenhouseStory(config.house));
          // and each of the two floors keeps its own window style
          const a = greenhouseStory(before) + 1, b = greenhouseStory(config.house) + 1;
          if (a !== b) {
            const w = config.house.windows, wa = w[a], wb = w[b];
            delete w[a]; delete w[b];
            if (wb) w[a] = wb;
            if (wa) w[b] = wa;
          }
          this.sql("INSERT OR REPLACE INTO settings (key, val) VALUES ('config', ?)", JSON.stringify(config));
        });
        this.broadcast({ type: "state", state: this.readState() });
        // a smaller house moves anyone left outside it back in
        for (const s of this.ctx.getWebSockets()) {
          const o = s.deserializeAttachment() as Peer | null;
          if (!o || !o.ready) continue;
          const { x, y } = o;
          clampPeer(o, config.house);
          if (o.x === x && o.y === y) continue;
          s.serializeAttachment(o);
          this.broadcast({ type: "move", sid: o.sid, x: o.x, y: o.y });
        }
        return;
      }
      case "jelly": {
        // adopt a jellyfish into a tank, name it, or move it to another tank (src/jellies.ts)
        const now = Date.now();
        if (now - peer.lastActAt < 600) return this.fail(ws, "slow");
        peer.lastActAt = now;
        ws.serializeAttachment(peer);
        let art: string | null = null;
        if (data.op === "adopt") {
          const rule = peer.isOwner ? { on: true, draw: true, only: null } : this.readConfig().jelly;
          if (!rule.on) return this.fail(ws, "off");
          art = validArt(data.art);
          if (art && !rule.draw && !TEMPLATES.some((t) => t.kind === "jelly" && t.art === art && (!rule.only || rule.only.includes(t.key)))) {
            return this.fail(ws, "art");
          }
        }
        try {
          const tanks = this.readPlants().filter((p) => isTank(p.deco));
          const r: { op: string; id: number; name: string; repeat?: boolean } =
            this.ctx.storage.transactionSync(() => handleJelly(this.jsql, peer, data, tanks, art));
          if (r.repeat) {
            // a request that already happened: tell the sender how things are, change nothing
            ws.send(JSON.stringify({ type: "state", state: this.readState(), event: { kind: "jelly", op: r.op, id: r.id, actor: peer.sid, repeat: true } }));
            if (r.op === "feed") this.sendPerks(peer.owner, {}, ws);
            return;
          }
          if (r.op === "adopt") this.addLedger("adopt", peer.name, r.name);
          if (r.op === "release") this.addLedger("release", peer.name, r.name);
          this.broadcast({ type: "state", state: this.readState(), event: { kind: "jelly", op: r.op, id: r.id, actor: peer.sid } });
          // the food came out of the feeder's bag: every tab of theirs sees the new count
          if (r.op === "feed") this.sendPerks(peer.owner);
        } catch (error) {
          if (error instanceof JellyError) return this.fail(ws, error.message);
          throw error;
        }
        return;
      }
      case "ping":
        if (this.advanceGrowth()) {
          await this.scheduleGrowth();
          this.broadcast({ type: "state", state: this.readState() });
        }
        return;
    }
  }

  private saveProfile(peer: Peer) {
    this.sql(
      `INSERT INTO profiles (owner, name, look, sprite, x, y, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner) DO UPDATE SET name = excluded.name, look = excluded.look, sprite = excluded.sprite,
         x = excluded.x, y = excluded.y, updated_at = excluded.updated_at`,
      peer.owner, peer.name, JSON.stringify(peer.look), peer.sprite ?? "", peer.x, peer.y ?? FLOOR_Y, Date.now()
    );
  }

  private leave(ws: WebSocket) {
    const peer = ws.deserializeAttachment() as Peer | null;
    if (!peer) return;
    this.broadcast({ type: "leave", sid: peer.sid }, ws);
    // remember where a signed-in visitor last stood
    if (peer.xid && peer.ready && peer.owner) {
      this.sql("UPDATE profiles SET x = ?, y = ? WHERE owner = ?", peer.x, peer.y ?? FLOOR_Y, peer.owner);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.leave(ws);
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.leave(ws);
    try {
      ws.close(1011, "error");
    } catch {
      // already closed
    }
  }
}

// ---------- X (Twitter) login ----------
// OAuth 2.0 with PKCE. The signed-in profile lives in a signed cookie; guests need none of this.

const SESSION_COOKIE = "fs_user";
const OAUTH_COOKIE = "fs_oauth";
const SESSION_DAYS = 30;
const enc = new TextEncoder();

const loginEnabled = (env: Env) => !!(env.X_CLIENT_ID && env.X_CLIENT_SECRET);

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function getCookie(request: Request, name: string): string {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

function setCookie(name: string, value: string, maxAge: number, path = "/"): string {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function sessionKey(env: Env) {
  return crypto.subtle.importKey("raw", enc.encode("flower-session:" + env.X_CLIENT_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function signSession(env: Env, user: XUser): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ ...user, exp: Date.now() + SESSION_DAYS * 86_400_000 })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await sessionKey(env), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

async function readSession(request: Request, env: Env): Promise<XUser | null> {
  if (!loginEnabled(env)) return null;
  const [body, sig] = getCookie(request, SESSION_COOKIE).split(".");
  if (!body || !sig) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await sessionKey(env), fromB64url(sig), enc.encode(body)))) return null;
    const u = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (!(u.exp > Date.now())) return null;
    return { id: String(u.id), handle: String(u.handle), name: String(u.name), avatar: String(u.avatar) };
  } catch {
    return null;
  }
}

async function startLogin(url: URL, env: Env): Promise<Response> {
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
  const auth = new URL("https://x.com/i/oauth2/authorize");
  auth.search = new URLSearchParams({
    response_type: "code",
    client_id: env.X_CLIENT_ID!,
    redirect_uri: `${url.origin}/auth/x/callback`,
    scope: "tweet.read users.read",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return new Response(null, {
    status: 302,
    headers: { Location: auth.toString(), "Set-Cookie": setCookie(OAUTH_COOKIE, `${state}.${verifier}`, 600, "/auth") },
  });
}

async function finishLogin(request: Request, url: URL, env: Env): Promise<Response> {
  const headers = new Headers({ Location: "/" });
  headers.append("Set-Cookie", setCookie(OAUTH_COOKIE, "", 0, "/auth"));
  const [state, verifier] = getCookie(request, OAUTH_COOKIE).split(".");
  const code = url.searchParams.get("code");
  if (!code || !state || !verifier || url.searchParams.get("state") !== state) {
    return new Response(null, { status: 302, headers });
  }
  try {
    const tok = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: "Basic " + btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${url.origin}/auth/x/callback`,
        code_verifier: verifier,
      }),
    });
    if (!tok.ok) throw new Error(`token ${tok.status} ${await tok.text()}`);
    const { access_token } = await tok.json<{ access_token: string }>();
    const me = await fetch("https://api.x.com/2/users/me?user.fields=profile_image_url", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!me.ok) throw new Error(`users/me ${me.status} ${await me.text()}`);
    const { data } = await me.json<{ data: { id: string; name: string; username: string; profile_image_url?: string } }>();
    const user: XUser = {
      id: data.id,
      handle: data.username,
      name: cleanText(data.name, data.username, 12),
      avatar: data.profile_image_url || "",
    };
    headers.append("Set-Cookie", setCookie(SESSION_COOKIE, await signSession(env, user), SESSION_DAYS * 86_400));
  } catch (err) {
    console.error("x login failed", err);
    headers.set("Location", "/#login-failed");
  }
  return new Response(null, { status: 302, headers });
}

// X avatars come through here so the shop canvas can draw them without tainting
async function proxyAvatar(url: URL): Promise<Response> {
  let src: URL;
  try {
    src = new URL(url.searchParams.get("u") || "");
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  if (src.protocol !== "https:" || !["pbs.twimg.com", "abs.twimg.com"].includes(src.hostname)) {
    return new Response("Bad Request", { status: 400 });
  }
  const r = await fetch(src.toString(), { cf: { cacheTtl: 86_400, cacheEverything: true } });
  const type = r.headers.get("Content-Type") || "";
  if (!r.ok || !type.startsWith("image/")) return new Response("Not Found", { status: 404 });
  return new Response(r.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400" } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const shop = () => env.FLOWER_SHOP.getByName(env.SHOP_ID || "flower-shop");

    if (url.pathname === "/api/templates") {
      return Response.json(TEMPLATES, { headers: { "Cache-Control": "public, max-age=300" } });
    }
    if (url.pathname === "/api/drinks") {
      return Response.json(
        { cats: DRINK_CATS, pal: CHARM_PAL, ring: CHARM_RING, drinks: DRINKS, seedPrice: SEED_PRICE, showMax: SHOW_MAX, items: ITEMS },
        { headers: { "Cache-Control": "public, max-age=300" } }
      );
    }
    if (url.pathname === "/api/me") {
      return Response.json(
        { login: loginEnabled(env), user: await readSession(request, env) },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    if (url.pathname === "/api/avatar") return proxyAvatar(url);
    if (url.pathname === "/auth/x" && loginEnabled(env)) return startLogin(url, env);
    if (url.pathname === "/auth/x/callback" && loginEnabled(env)) return finishLogin(request, url, env);
    if (url.pathname === "/auth/logout" && request.method === "POST") {
      return new Response(null, { status: 204, headers: { "Set-Cookie": setCookie(SESSION_COOKIE, "", 0) } });
    }
    if (url.pathname === "/ws") {
      const user = await readSession(request, env);
      const fwd = new Request(request);
      fwd.headers.delete("X-Shop-User");
      if (user) fwd.headers.set("X-Shop-User", encodeURIComponent(JSON.stringify(user)));
      return shop().fetch(fwd);
    }
    if (url.pathname === "/api/state") return shop().fetch(request);
    return env.ASSETS.fetch(request);
  },
};
