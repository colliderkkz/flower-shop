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
        R(c, bx, top + 10, 30, 20, "#b59670"); R(c, bx + 1, top + 11, 28, 18, "#5d7564");
        for (let i = 0; i < 4; i++) R(c, bx + 4, top + 14 + i * 4, 8 + ((i * 7) % 13), 1, "#8aa392");
        R(c, bx + 22, top + 14, 3, 3, "#c79aa5"); R(c, bx + 23, top + 17, 1, 3, "#8aa392");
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
        R(c, 146, top + 12, 14, 18, "#c4a27a"); R(c, 147, top + 13, 12, 16, "#fff6e8");
        R(c, 152, top + 17, 3, 10, T.leaf); R(c, 150, top + 20, 2, 4, T.leaf); R(c, 155, top + 19, 2, 4, T.leaf); R(c, 153, top + 16, 1, 1, "#eaa7b8");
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
    // the floor's plaque, right of the stairs
    if (k > 0) {
      const n = String(k + 1) + "F";
      const w = n.length * 4 + 3;
      R(c, 134, top + 4 + (k >= topStory ? 4 : 0), w, 9, "#4f6fae"); R(c, 135, top + 5 + (k >= topStory ? 4 : 0), w - 2, 7, "#6d8fd0");
      glyphs(c, n, 136, top + 6 + (k >= topStory ? 4 : 0), "#ffffff");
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
    for (let y = apex + 3; y < base; y++) { const hg = hwAt(y - 2) - 2; if (hg > 0) R(c, cx, y, 1, 1, "#d7263d"); }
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

  function paintStairsAndBeams(c) {
    const RW = W - 18;
    for (let k = 1; k <= topStory; k++) {
      const fy = FLOOR_Y - k * STORY_H;
      R(c, 18, fy, 99, 1, INK); R(c, 18, fy + 1, 99, 2, "#b07a4a"); R(c, 18, fy + 3, 99, 1, INK);
      R(c, 129, fy, RW - 129, 1, INK); R(c, 129, fy + 1, RW - 129, 2, "#b07a4a"); R(c, 129, fy + 3, RW - 129, 1, INK);
      for (let x = 24; x < RW; x += 17) if (x < 117 || x > 129) R(c, x, fy + 1, 1, 2, "#966639");
      R(c, 130, fy - 7, 2, 7, "#8a5a32"); R(c, 129, fy - 8, 4, 2, "#d4a373");
      const topRail = k === 1 ? fy : fy + 3;
      R(c, 118, topRail, 2, fy + STORY_H - topRail, "#8a5a32");
      R(c, 127, topRail, 2, fy + STORY_H - topRail, "#8a5a32");
      for (let ry = fy + 6; ry < fy + STORY_H; ry += 7) { R(c, 120, ry, 7, 1, INK); R(c, 120, ry + 1, 7, 1, "#c08552"); }
      // ivy winding up the ladder rail
      const T = themeAt(k - 1);
      for (let y = fy + STORY_H - 2; y > fy + 4; y--) {
        if (y % 5 === 0) R(c, 129, y, 2, 1, T.leaf);
        if (y % 5 === 2) R(c, 126, y, 1, 2, T.leaf2);
      }
    }
  }

  let decorCache = null;
  let decorKey = "";
  function decorLayer() {
    const key = [W, H, yOff, topStory, greenhouseFloor()].join("|");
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
    const a = 0.16 * (1 - skyNow.dark);
    g.save();
    g.globalAlpha = a;
    for (const p of shop.plants) {
      if (p.deco !== "window") continue;
      const dx = p.x - 74, dy = p.y - 66;
      const fy = floorOf(p.y);
      const y0 = 69 + dy;
      for (let y = y0; y < fy - 1; y++) {
        const s = Math.round((y - y0) * 0.75);
        const x0 = 47 + dx + s, x1 = Math.min(W - 19, 103 + dx + s);
        if (x1 > x0) R(g, x0, y, x1 - x0, 1, (y >> 1) % 2 ? "#fff1b8" : "#fff6cf");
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
