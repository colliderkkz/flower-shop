// Jellyfish live in jellyfish tanks. A tank is a piece of furniture (a plants row with deco "tank");
// each jellyfish is a row in `jellies` that belongs to one tank (tank_id), or to none yet (tank_id 0: waiting
// for its keeper to choose a tank). Players adopt a jellyfish into a tank with room, name it, and may move
// it to another tank. Tanks with jellyfish in them cannot be removed.
// No Cloudflare imports, so node tests can drive these functions with any SQLite.
import { TEMPLATES } from "./templates.ts";
import { cleanName } from "./profiles.ts";

// what a tank holds by default, per kind of tank; a tank may override it (jelly_tanks.capacity)
export const TANK_TYPES: Record<string, { capacity: number }> = { tank: { capacity: 4 } };
export const isTank = (deco: unknown) => typeof deco === "string" && Object.hasOwn(TANK_TYPES, deco);
// a newborn jellyfish; mood and fullness are kept for the raising features to come and do not change yet
export const JELLY_START = { status: "calm", mood: 80, fullness: 80 };

type Row = Record<string, unknown>;
export interface Sql {
  exec(query: string, ...args: unknown[]): { toArray(): Row[]; one(): Row };
}
export interface Tank { id: number; deco: string; x: number; y: number }
export interface LegacyJelly { id: number; kind: string; x: number; y: number; art: string; owner: string; plantedBy: string; plantedAt: number; note?: string; pot?: number; handle?: string }
export interface Keeper { owner: string; name: string; handle?: string; isOwner?: boolean }

const FLOOR_Y = 172;
const STORY_H = 70;
const storyOf = (y: number) => Math.floor((FLOOR_Y - y) / STORY_H);

export function initJellies(sql: Sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS jellies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tank_id INTEGER NOT NULL DEFAULT 0,
      owner TEXT NOT NULL,
      adopter TEXT NOT NULL,
      handle TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      species TEXT NOT NULL,
      art TEXT NOT NULL,
      adopted_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'calm',
      mood INTEGER NOT NULL DEFAULT 80,
      fullness INTEGER NOT NULL DEFAULT 80,
      data TEXT NOT NULL DEFAULT '{}',
      legacy_plant_id INTEGER UNIQUE
    );
    CREATE INDEX IF NOT EXISTS jellies_tank ON jellies(tank_id);
    CREATE TABLE IF NOT EXISTS jelly_tanks (plant_id INTEGER PRIMARY KEY, capacity INTEGER NOT NULL);`);
}

// the preset a jellyfish drawing comes from, or "custom" for a hand-drawn one
export function speciesOf(art: string): { key: string; name: string } {
  const t = TEMPLATES.find((t) => t.kind === "jelly" && t.art === art);
  return t ? { key: t.key, name: t.name } : { key: "custom", name: "手绘水母" };
}

export function capacityOf(sql: Sql, tank: { id: number; deco: string }): number {
  const row = sql.exec("SELECT capacity FROM jelly_tanks WHERE plant_id = ?", tank.id).toArray()[0];
  return row ? Number(row.capacity) : TANK_TYPES[tank.deco]?.capacity ?? 0;
}
const countIn = (sql: Sql, tankId: number) => Number(sql.exec("SELECT COUNT(*) AS n FROM jellies WHERE tank_id = ?", tankId).one().n);

// Jellyfish from before tanks: they floated in the air as plants rows (kind "jelly"). Each one becomes a
// jellyfish kept by whoever put it there, in the nearest tank with room on the same floor, or waiting for a
// tank when there is none. The original rows are left exactly as they were (the scene just stops drawing
// them), and legacy_plant_id makes running this again add nothing. Returns how many were added.
export function migrateLegacyJellies(sql: Sql, plants: LegacyJelly[], tanks: Tank[]): number {
  const room = new Map(tanks.map((t) => [t.id, capacityOf(sql, t) - countIn(sql, t.id)]));
  let added = 0;
  for (const p of plants.filter((p) => p.kind === "jelly").sort((a, b) => a.id - b.id)) {
    if (sql.exec("SELECT id FROM jellies WHERE legacy_plant_id = ?", p.id).toArray().length) continue;
    const near = tanks
      .filter((t) => storyOf(t.y) === storyOf(p.y) && (room.get(t.id) ?? 0) > 0)
      .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x) || a.id - b.id)[0];
    const sp = speciesOf(p.art);
    // everything the old row said, kept with the jellyfish as well
    const legacy = { x: p.x, y: p.y, note: p.note ?? "", pot: p.pot ?? 0, plantedBy: p.plantedBy, plantedAt: p.plantedAt };
    sql.exec(
      `INSERT OR IGNORE INTO jellies (tank_id, owner, adopter, handle, name, species, art, adopted_at, status, mood, fullness, data, legacy_plant_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      near ? near.id : 0, p.owner, p.plantedBy || "路人", p.handle ?? "", sp.name, sp.key, p.art, p.plantedAt,
      JELLY_START.status, JELLY_START.mood, JELLY_START.fullness, JSON.stringify({ legacy }), p.id
    );
    if (near) room.set(near.id, (room.get(near.id) ?? 0) - 1);
    added++;
  }
  return added;
}

// the plants rows that are now jellyfish in tanks, so the scene no longer floats them
export function migratedPlantIds(sql: Sql): Set<number> {
  return new Set(sql.exec("SELECT legacy_plant_id AS id FROM jellies WHERE legacy_plant_id IS NOT NULL").toArray().map((r) => Number(r.id)));
}

// what everyone may see: never the keeper's owner id, only its last six characters to recognise their own
export function readJellies(sql: Sql) {
  return sql.exec("SELECT * FROM jellies ORDER BY id ASC").toArray().map((r) => ({
    id: Number(r.id),
    tank: Number(r.tank_id),
    name: String(r.name),
    species: String(r.species),
    art: String(r.art),
    adopter: String(r.adopter),
    handle: String(r.handle),
    keeper: String(r.owner).slice(-6),
    adoptedAt: Number(r.adopted_at),
    status: String(r.status),
    mood: Number(r.mood),
    fullness: Number(r.fullness),
  }));
}

export function tankCapacities(sql: Sql, tanks: Tank[]): Record<number, number> {
  return Object.fromEntries(tanks.map((t) => [t.id, capacityOf(sql, t)]));
}

// the shop's own jellyfish, in the built-in tank, so that tank keeps the swimmer it always had (once)
export function seedShopJelly(sql: Sql, tanks: Tank[]) {
  if (sql.exec("SELECT val FROM meta WHERE key = 'shop_jelly'").toArray().length) return;
  const tank = tanks.filter((t) => t.deco === "tank").sort((a, b) => a.id - b.id)[0];
  if (tank && countIn(sql, tank.id) < capacityOf(sql, tank)) {
    const t = TEMPLATES.find((t) => t.key === "jelly-pink");
    sql.exec(
      `INSERT INTO jellies (tank_id, owner, adopter, name, species, art, adopted_at, status, mood, fullness)
       VALUES (?, '', '花铺', '小粉', 'jelly-pink', ?, ?, ?, ?, ?)`,
      tank.id, t ? t.art : "", Date.now(), JELLY_START.status, JELLY_START.mood, JELLY_START.fullness
    );
  }
  sql.exec("INSERT OR REPLACE INTO meta (key, val) VALUES ('shop_jelly', 1)");
}

export class JellyError extends Error {}

// adopt / rename / move. `art` has been checked by the caller; `tanks` are the tanks in the shop now.
// Only a jellyfish's keeper manages it; the shop's own jellyfish (no keeper) are managed by the shop owner.
export function handleJelly(sql: Sql, who: Keeper, data: Row, tanks: Tank[], art: string | null) {
  if (!who.owner) throw new JellyError("owner");
  const tankOf = (id: unknown) => tanks.find((t) => t.id === Number(id) && isTank(t.deco));
  const hasRoom = (t: Tank) => countIn(sql, t.id) < capacityOf(sql, t);
  if (data.op === "adopt") {
    const tank = tankOf(data.tank);
    if (!tank) throw new JellyError("tank");
    if (!hasRoom(tank)) throw new JellyError("tank-full");
    if (!art) throw new JellyError("art");
    const sp = speciesOf(art);
    const name = data.name === undefined || data.name === "" ? sp.name : cleanName(data.name);
    if (!name) throw new JellyError("name");
    const id = Number(sql.exec(
      `INSERT INTO jellies (tank_id, owner, adopter, handle, name, species, art, adopted_at, status, mood, fullness)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      tank.id, who.owner, who.name || "路人", who.handle ?? "", name, sp.key, art, Date.now(),
      JELLY_START.status, JELLY_START.mood, JELLY_START.fullness
    ).one().id);
    return { op: "adopt", id, name };
  }
  const jelly = sql.exec("SELECT * FROM jellies WHERE id = ?", Number(data.id)).toArray()[0];
  if (!jelly) throw new JellyError("gone");
  const keeper = String(jelly.owner);
  if (keeper ? keeper !== who.owner : !who.isOwner) throw new JellyError("owner");
  if (data.op === "rename") {
    const name = cleanName(data.name);
    if (!name) throw new JellyError("name");
    sql.exec("UPDATE jellies SET name = ? WHERE id = ?", name, jelly.id);
    return { op: "rename", id: Number(jelly.id), name };
  }
  if (data.op === "move") {
    const tank = tankOf(data.tank);
    if (!tank) throw new JellyError("tank");
    if (tank.id === Number(jelly.tank_id)) throw new JellyError("same-tank");
    if (!hasRoom(tank)) throw new JellyError("tank-full");
    sql.exec("UPDATE jellies SET tank_id = ? WHERE id = ?", tank.id, jelly.id);
    return { op: "move", id: Number(jelly.id), name: String(jelly.name) };
  }
  throw new JellyError("op");
}

// a tank may only be taken away once it is empty
export const tankBusy = (sql: Sql, tankId: number) => countIn(sql, tankId) > 0;
