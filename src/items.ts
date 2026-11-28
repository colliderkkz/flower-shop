// Things a player owns besides the shop's plants.
//   - ITEMS is the catalog of counter goods that go into the bag: consumable, stackable things such as
//     水母营养液. Adding a new one is one entry here (and its icon art).
//   - `inventory` keeps how many of each a player has: one row per owner and item, a count that can
//     never go below zero (a CHECK, and every take is a single conditional UPDATE).
//   - The bag also shows the drink charms and seed packs, which stay where they always were (perks,
//     src/perks.ts): there is one place that says what someone owns, never two.
//   - `requests` remembers the request ids of buys and uses for a day, so a request sent twice
//     (a double click, a resend after a reconnect) only counts once.
// No Cloudflare imports, so node tests can drive these functions with any SQLite.

export interface Item {
  key: string;
  name: string;
  desc: string;
  kind: "consumable";
  price: number; // in 花币, shown on the counter; like everything there it is free for now
  buyMax: number; // most in one purchase
  stackMax: number; // most one player can hold
  art: string[]; // 12 wide, CHARM_PAL letters, "." transparent
}

export const ITEMS: Item[] = [
  {
    key: "jelly-food", name: "水母营养液", desc: "喂水母一份：饱腹度 +35，心情 +10", kind: "consumable",
    price: 6, buyMax: 20, stackMax: 999,
    art: [
      "....kkkk....",
      "....knnk....",
      "...kkNNkk...",
      "....kwck....",
      "...kwccck...",
      "..kwccccck..",
      ".kwbbbbbbbk.",
      ".kwbpbbbbBk.",
      ".kbppbbcbBk.",
      ".kbbpbbbbBk.",
      ".kbbbbbbbBk.",
      "..kBBBBBBk..",
      "...kkkkkk...",
    ],
  },
];
export const itemOf = (key: unknown) => ITEMS.find((i) => i.key === key);
export const JELLY_FOOD = "jelly-food";

type Row = Record<string, unknown>;
export interface Sql {
  exec(query: string, ...args: unknown[]): { toArray(): Row[]; one(): Row };
}

export class ItemError extends Error {}

export function initItems(sql: Sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS inventory (
      owner TEXT NOT NULL,
      item TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (owner, item)
    );
    CREATE TABLE IF NOT EXISTS requests (owner TEXT NOT NULL, req TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (owner, req));`);
}

export function countOf(sql: Sql, owner: string, key: string): number {
  const row = sql.exec("SELECT qty FROM inventory WHERE owner = ? AND item = ?", owner, key).toArray()[0];
  return row ? Number(row.qty) : 0;
}

// what someone holds, item key -> count (items they have run out of are left out)
export function inventoryOf(sql: Sql, owner: string): Record<string, number> {
  if (!owner) return {};
  return Object.fromEntries(
    sql.exec("SELECT item, qty FROM inventory WHERE owner = ? AND qty > 0 ORDER BY item", owner).toArray()
      .filter((r) => itemOf(r.item))
      .map((r) => [String(r.item), Number(r.qty)])
  );
}

// add n of an item; refuses (and adds nothing) past the item's stack limit
export function addItem(sql: Sql, owner: string, key: string, n: number): number {
  const item = itemOf(key);
  if (!item || !owner) throw new ItemError("item");
  if (!Number.isInteger(n) || n < 1) throw new ItemError("qty");
  if (countOf(sql, owner, key) + n > item.stackMax) throw new ItemError("stack");
  return Number(sql.exec(
    `INSERT INTO inventory (owner, item, qty, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(owner, item) DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at RETURNING qty`,
    owner, key, n, Date.now()
  ).one().qty);
}

// use n of an item: one conditional update, so the count can't go below zero; false when there aren't enough
export function takeItem(sql: Sql, owner: string, key: string, n = 1): boolean {
  if (!owner || !Number.isInteger(n) || n < 1) return false;
  return sql.exec(
    "UPDATE inventory SET qty = qty - ?, updated_at = ? WHERE owner = ? AND item = ? AND qty >= ? RETURNING qty",
    n, Date.now(), owner, key, n
  ).toArray().length > 0;
}

// a guest who signs in brings their bag to the account (up to each item's stack limit)
export function mergeInventory(sql: Sql, from: string, to: string) {
  if (!from || !to || from === to) return;
  for (const r of sql.exec("SELECT item, qty FROM inventory WHERE owner = ?", from).toArray()) {
    const item = itemOf(r.item);
    if (item) {
      const n = Math.min(item.stackMax, countOf(sql, to, item.key) + Number(r.qty));
      sql.exec(
        `INSERT INTO inventory (owner, item, qty, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(owner, item) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at`,
        to, item.key, n, Date.now()
      );
    }
  }
  sql.exec("DELETE FROM inventory WHERE owner = ?", from);
}

const REQ_RE = /^[\w-]{8,64}$/;
export const validReq = (req: unknown): req is string => typeof req === "string" && REQ_RE.test(req);

// true the first time this owner sends this request id; false for a repeat. Old ids are forgotten after a day.
export function claimRequest(sql: Sql, owner: string, req: string, now = Date.now()): boolean {
  sql.exec("DELETE FROM requests WHERE at < ?", now - 86_400_000);
  return sql.exec("INSERT OR IGNORE INTO requests (owner, req, at) VALUES (?, ?, ?) RETURNING req", owner, req, now).toArray().length > 0;
}
