// The counter café: drinks (each comes with a keepsake charm for your profile) and seed packs for the
// seasons that are not now. Shared by the worker (what can be bought) and the page (/api/drinks: names and art).
// Prices are in 花币 (shop coins) for when payment exists; for now every purchase is free.
import { SEASONS, type Season } from "./templates.ts"; // with the extension, so node tests can import this file too

export const DRINK_CATS = [{"key":"coffee","name":"咖啡"},{"key":"milk","name":"牛奶"},{"key":"tea","name":"茶饮"}] as const;

// Charm art: 12 wide, one CHARM_PAL letter per pixel ("." is transparent); the key ring is added on top.
export const CHARM_PAL: Record<string, string> = {"k":"#26221e","w":"#ffffff","m":"#fff6e0","s":"#cdc4b3","S":"#8c857b","g":"#4f8f3f","G":"#2f5e2a","l":"#94c96f","b":"#4e94d0","B":"#2b5f8a","c":"#c4e4f6","r":"#e5484d","R":"#a82035","p":"#ff9fb6","P":"#e0708e","y":"#ffcf4a","Y":"#e09a1a","o":"#dc784b","O":"#a8502a","n":"#8a5a34","N":"#5e3b20","v":"#a98be0","V":"#6f55b0"};
export const CHARM_RING = ["....kkkk....","...k....k...","....kkkk...."];

export interface Drink { key: string; cat: string; name: string; desc: string; price: number; art: string[] }
export const DRINKS: Drink[] = [
  {
    key: "americano", cat: "coffee", name: "美式咖啡", desc: "苦一点，醒得快", price: 12,
    art: [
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
    ],
  },
  {
    key: "latte", cat: "coffee", name: "焦糖拿铁", desc: "三层分明，奶泡厚厚的", price: 16,
    art: [
      "..kkkkkkkk..",
      "..kwmmmmmk..",
      "..kcmmmmmk..",
      "..kcooooOk..",
      "..kcooooOk..",
      "..kcnnnnNk..",
      "..kcnnnnNk..",
      "..kcnnnnNk..",
      "..kkkkkkkk..",
    ],
  },
  {
    key: "cappuccino", cat: "coffee", name: "卡布奇诺", desc: "奶泡上撒了可可粉", price: 15,
    art: [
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
    ],
  },
  {
    key: "strawberry", cat: "milk", name: "草莓牛奶", desc: "粉粉的，甜甜的", price: 10,
    art: [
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
    ],
  },
  {
    key: "banana", cat: "milk", name: "香蕉牛奶", desc: "圆滚滚的小罐子", price: 10,
    art: [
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
    ],
  },
  {
    key: "cocoa", cat: "milk", name: "棉花糖可可", desc: "热乎乎，飘着两颗棉花糖", price: 14,
    art: [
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
    ],
  },
  {
    key: "matcha", cat: "tea", name: "抹茶拿铁", desc: "牛奶在抹茶里打转", price: 16,
    art: [
      "..kkkkkkkk..",
      "..kcwmmmmk..",
      "..kclmlllk..",
      "..kcllmllk..",
      "..kcgllglk..",
      "..kcgggggk..",
      "..kcgggGGk..",
      "...kgggGk...",
      "...kkkkkk...",
    ],
  },
  {
    key: "osmanthus", cat: "tea", name: "桂花乌龙", desc: "秋天的味道，漂着小桂花", price: 14,
    art: [
      "..kkkkkkkk..",
      "..kcccccck..",
      "..kcyYyYyk..",
      "..kcYYYYYk..",
      "..kcYyYYYk..",
      "..kcYYYYYk..",
      "..kcYYYYOk..",
      "...kYYYOk...",
      "...kkkkkk...",
    ],
  },
];

export const SEED_PRICE = 20;
export const SHOW_MAX = 5; // charms hung on a profile at once
export const isDrink = (k: unknown): k is string => typeof k === "string" && DRINKS.some((d) => d.key === k);

// what one visitor has bought, kept per owner in the shop's SQLite
export interface Perks {
  purchases: number; // any purchase opens the greenhouse
  seeds: Season[]; // seed packs owned (the current season is always free)
  charms: Record<string, number>; // drink key -> how many
  shown: string[]; // charms hung on the profile, in order
  granted: boolean; // the owner let them into the greenhouse
}
export const emptyPerks = (): Perks => ({ purchases: 0, seeds: [], charms: {}, shown: [], granted: false });

// tidy whatever was stored (or merged) into a valid Perks
export function cleanPerks(p: Partial<Perks> | null | undefined): Perks {
  const out = emptyPerks();
  if (!p) return out;
  out.purchases = Number.isInteger(p.purchases) && (p.purchases as number) > 0 ? (p.purchases as number) : 0;
  out.seeds = SEASONS.filter((s) => Array.isArray(p.seeds) && p.seeds.includes(s));
  for (const d of DRINKS) {
    const n = p.charms && Number((p.charms as Record<string, unknown>)[d.key]);
    if (n && Number.isInteger(n) && n > 0) out.charms[d.key] = Math.min(n, 9999);
  }
  out.shown = (Array.isArray(p.shown) ? p.shown : []).filter((k, i, a) => isDrink(k) && out.charms[k] && a.indexOf(k) === i).slice(0, SHOW_MAX);
  out.granted = !!p.granted;
  return out;
}

export const greenhouseOpen = (p: Perks, isOwner: boolean) => isOwner || p.purchases > 0 || p.granted;
// the current season is free for everyone; another season needs the greenhouse and that season's seeds
export const seasonPlantable = (p: Perks, isOwner: boolean, season: string, current: string) =>
  !season || season === current || isOwner || (greenhouseOpen(p, false) && (p.seeds as string[]).includes(season));
