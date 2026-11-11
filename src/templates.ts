// Flower art: 11 x 15 grid, one hex char per pixel (palette index, 0 = transparent).
// Rows are bottom-aligned: the last row sits on the soil.
export const ART_W = 11;
export const ART_H = 15;
export const ART_LEN = ART_W * ART_H;

const RAW: Array<{ key: string; name: string; rows: string[] }> = [
  {
    key: "rose",
    name: "玫瑰",
    rows: [
      "0000f3f0000",
      "000f333f000",
      "00f33f33f00",
      "00f3f33ff00",
      "00ff333ff00",
      "000fffff000",
      "00000b00000",
      "000a0b00000",
      "00aa0b00a00",
      "000aab0aa00",
      "00000bb0000",
      "00000b00000",
      "00000b00000",
    ],
  },
  {
    key: "sunflower",
    name: "向日葵",
    rows: [
      "00005550000",
      "00555d55500",
      "05551115550",
      "0551ccc1550",
      "55d1ccc1d55",
      "0551ccc1550",
      "05551115550",
      "00555d55500",
      "00005550000",
      "00000900000",
      "0aa00900000",
      "00aa0900aa0",
      "00009909a00",
      "00000990000",
      "00000900000",
    ],
  },
  {
    key: "dandelion",
    name: "蒲公英",
    rows: [
      "00000000200",
      "000e202e000",
      "00e22222e00",
      "0e2222222e0",
      "02222c22220",
      "0e2222222e0",
      "00e22222e00",
      "000e2e2e000",
      "00000900000",
      "00000900000",
      "0a000900000",
      "0aa00900aa0",
      "00aa0909a00",
      "000a0990000",
      "00000900000",
    ],
  },
  {
    key: "higanbana",
    name: "彼岸花",
    rows: [
      "30000300003",
      "03003030030",
      "00333333300",
      "033f333f330",
      "30033f33003",
      "00030f03000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
    ],
  },
  {
    key: "tulip",
    name: "郁金香",
    rows: [
      "00300300300",
      "00363636300",
      "00366666300",
      "00336663300",
      "00033333000",
      "00000900000",
      "0a000900000",
      "0aa00900aa0",
      "00aa090aa00",
      "00aa090aa00",
      "000a999a000",
      "00000900000",
      "00000900000",
    ],
  },
  {
    key: "lily",
    name: "铃兰",
    rows: [
      "00099999000",
      "00900900900",
      "02200900220",
      "0ee00900ee0",
      "00999999900",
      "00220900220",
      "00ee0900ee0",
      "00000900000",
      "0aa00900000",
      "0aaa0900000",
      "00aa0900000",
      "000a9900000",
      "00000900000",
      "00000900000",
    ],
  },
  {
    key: "lavender",
    name: "薰衣草",
    rows: [
      "00000700000",
      "00707770700",
      "07770707770",
      "00707770700",
      "07770707770",
      "00707770700",
      "00b00b00b00",
      "00b00b00b00",
      "000b0b0b000",
      "000b0b0b000",
      "0000bbb0000",
      "00000b00000",
      "00000b00000",
      "00000b00000",
    ],
  },
  {
    key: "hydrangea",
    name: "绣球",
    rows: [
      "00088788000",
      "00878888700",
      "08888788880",
      "08788888780",
      "00888878800",
      "00088888000",
      "00000900000",
      "00aa0900aa0",
      "0aaaa9aaaa0",
      "00aa090aa00",
      "00000900000",
      "00000900000",
      "00000900000",
    ],
  },
];

function normalize(rows: string[]): string {
  const padded: string[] = [];
  const top = Math.max(0, ART_H - rows.length);
  for (let r = 0; r < ART_H; r++) {
    const src = r < top ? "" : rows[r - top] ?? "";
    padded.push(src.padEnd(ART_W, "0").slice(0, ART_W));
  }
  return padded.join("");
}

export const TEMPLATES = RAW.map((t) => ({ key: t.key, name: t.name, art: normalize(t.rows) }));

export function templateArt(key: string): string {
  return (TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0]).art;
}
