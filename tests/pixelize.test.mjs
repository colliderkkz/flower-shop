import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { convert, closestHex } = require("../public/pixelize.js");

const PAL = [null, "#26221e", "#ffffff", "#e5484d", "#4e94d0", "#ffcf4a", "#4f8f3f"];
// a red disc on a flat background, sw x sh
function disc(sw = 128, sh = 128, bg = [255, 255, 255], fg = [230, 70, 75]) {
  const a = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const inside = (x - sw / 2) ** 2 + (y - sh / 2) ** 2 < (Math.min(sw, sh) * 0.3) ** 2;
    a.set([...(inside ? fg : bg), 255], (y * sw + x) * 4);
  }
  return a;
}
const at = (r, w, x, y) => r.idx[y * w + x];

test("flat background is removed and the subject gets an ink outline", () => {
  const r = convert(disc(), 128, 128, { palette: PAL, ink: 1 });
  assert.equal(r.idx.length, 256);
  assert.equal(at(r, 16, 0, 0), -1);
  assert.equal(at(r, 16, 8, 8), 3);
  assert.ok(r.idx.includes(1));
  assert.equal(r.bgHex, "#ffffff");
});

test("options: keep background, no outline, colour cap", () => {
  const r = convert(disc(), 128, 128, { palette: PAL, removeBg: false, outline: false, colors: 2 });
  assert.equal(r.bgHex, null);
  assert.ok(!r.idx.includes(-1));
  assert.ok(new Set(r.idx).size <= 2);
});

test("transparent pixels stay empty", () => {
  const a = disc(); for (let i = 3; i < a.length; i += 4) if (a[i - 3] === 255 && a[i - 1] === 255) a[i] = 0;
  const r = convert(a, 128, 128, { palette: PAL, outline: false });
  assert.equal(at(r, 16, 0, 0), -1);
  assert.equal(at(r, 16, 8, 8), 3);
});

test("character size with colours taken from the picture", () => {
  const CPAL = [null, "#26221e", ...Array(14).fill("#cccccc")];
  const r = convert(disc(104, 160, [40, 120, 200], [20, 200, 90]), 104, 160, { w: 13, h: 20, palette: CPAL, ink: 1, adaptive: true, colors: 0 });
  assert.equal(r.idx.length, 13 * 20);
  assert.equal(r.palette.length, 16);
  assert.equal(r.palette[0], null);
  assert.equal(r.palette[1], "#26221e"); // the ink stays
  const mid = r.palette[at(r, 13, 6, 10)];
  const [R, G, B] = [1, 3, 5].map((i) => parseInt(mid.slice(i, i + 2), 16));
  assert.ok(G > R && G > B, `middle should be green, got ${mid}`);
  assert.equal(at(r, 13, 0, 0), -1);
});

test("closestHex picks the nearest swatch", () => {
  assert.equal(closestHex("#ffe0e8", ["#ffe3ea", "#dcefff"]), "#ffe3ea");
  assert.equal(closestHex(null, ["#a", "#b"]), "#a");
});
