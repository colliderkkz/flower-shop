// What a player can put on their Flower Feed profile besides the avatar (src/avatars.ts):
// a display name and a short, ordered list of friend links. No imports, so tests can load this file.

export const NAME_MAX = 12;
export const LINKS_MAX = 8;
export const LINK_NAME_MAX = 16;
export const LINK_URL_MAX = 200;

type Link = { name: string; url: string };

// a display name: 1 to 12 characters, no control characters or angle brackets; "" when unusable
export function cleanName(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = v.replace(/[\u0000-\u001f<>]/g, " ").trim();
  return Array.from(t).slice(0, NAME_MAX).join("");
}

// friend links in the order shown: http(s) addresses only, each with a short title.
// Returns null when anything in the list is unusable, so a bad entry is reported rather than dropped.
export function cleanLinks(v: unknown): Link[] | null {
  if (!Array.isArray(v) || v.length > LINKS_MAX) return null;
  const out: Link[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") return null;
    const { name, url } = item as Record<string, unknown>;
    const title = typeof name === "string" ? name.replace(/[\u0000-\u001f<>]/g, " ").trim() : "";
    if (!title || Array.from(title).length > LINK_NAME_MAX) return null;
    if (typeof url !== "string" || url.length > LINK_URL_MAX) return null;
    let u: URL;
    try { u = new URL(url.trim()); } catch { return null; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    out.push({ name: title, url: u.href });
  }
  return out;
}
