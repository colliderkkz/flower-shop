  // ---------- the sky outside: one continuous field of dithered cloud, shared by every window ----------
  // Each window looks out from where it really hangs on the building, so different floors see
  // different parts of the same sky. Two cloud layers drift at different, very slow speeds (far
  // slower than near) for depth; the low floors look into a soft haze near the horizon, the top
  // floors into clearer, greyer-blue air. Clouds are value noise quantised into five tones with a
  // 4 x 4 Bayer matrix, so their edges dissolve into scattered pixels instead of hard outlines.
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
  const SKY_OCT = {
    near: [[48, 16, 0.5], [24, 8, 0.27], [12, 4, 0.15], [6, 2, 0.08]],
    far: [[96, 12, 0.55], [48, 6, 0.3], [24, 3, 0.15]],
  };
  const skyRowCache = { near: new Map(), far: new Map() };
  // one row of one layer, computed once and kept
  function skyRow(layer, y) {
    const cache = skyRowCache[layer];
    let row = cache.get(y);
    if (!row) {
      row = new Float32Array(SKY_P);
      const oct = SKY_OCT[layer];
      const seed = layer === "near" ? 11 : 29;
      for (let x = 0; x < SKY_P; x++) {
        let v = 0;
        for (let i = 0; i < oct.length; i++) v += skyNoise(x, y, oct[i][0], oct[i][1], seed + i) * oct[i][2];
        row[x] = v;
      }
      cache.set(y, row);
    }
    return row;
  }

  // palettes: [speck, base, upper air, cloud 1..4]
  const SKY_PAL = {
    night: ["#172039", "#1c2645", "#18203d", "#25315a", "#2e3b66", "#384770", "#44537b"],
    blue: ["#3f4b7a", "#46538a", "#3b4677", "#56628f", "#67709a", "#827fa3", "#9d93ad"],
    dawn: ["#b0bbd6", "#bdc6df", "#a9b4d2", "#d0d3e4", "#e3dade", "#f0e2da", "#f8ecdf"],
    day: ["#abcedc", "#bcdde6", "#aecbdd", "#cbe5ea", "#d9ecec", "#e6f1ec", "#f3f6ec"],
    dusk: ["#abb0cf", "#b8bed8", "#a5aaca", "#ccc5da", "#ddcfd6", "#edd8cf", "#f7e6d3"],
  };
  function skyPalette(d) {
    const t = d.getHours() + d.getMinutes() / 60;
    const { rise, set } = sunTimes(d);
    const keys = [
      [rise - 1.1, "night"], [rise - 0.4, "blue"], [rise + 0.1, "dawn"], [rise + 1.3, "day"],
      [set - 1.2, "day"], [set - 0.2, "dusk"], [set + 0.5, "blue"], [set + 1.2, "night"],
    ];
    if (t < keys[0][0] || t >= keys[keys.length - 1][0]) return SKY_PAL.night.slice();
    for (let i = 0; i + 1 < keys.length; i++) {
      const [t0, a] = keys[i], [t1, b] = keys[i + 1];
      if (t >= t0 && t < t1) {
        const f = Math.round(((t - t0) / (t1 - t0)) * 12) / 12; // 12 steps per change: few rebuilds
        return SKY_PAL[a].map((c, j) => mixHex(c, SKY_PAL[b][j], f));
      }
    }
    return SKY_PAL.day.slice();
  }

  // the tone index (0..6 into the palette) of scene pixel (x, y) at time `now`
  function skyToneAt(x, y, now, dark) {
    const r = Math.max(SKY_Y0, Math.round(y));
    const offN = Math.floor(now / 4200), offF = Math.floor(now / 11000);
    const xi = ((Math.round(x) % SKY_P) + SKY_P) % SKY_P;
    const n = skyRow("near", r)[(xi + offN) % SKY_P];
    const f = skyRow("far", r + 400)[(xi + offF) % SKY_P];
    const alt = Math.min(1, Math.max(0, (172 - r) / 760)); // 0 at the ground, 1 at the roof of a tall shop
    const near = Math.min(1, Math.max(0, (n - 0.5 + alt * 0.03) * 4.2));
    const far = Math.min(1, Math.max(0, (f - 0.55) * 3)) * 0.45;
    const haze = Math.max(0, 1 - alt * 3.2) ** 2 * 0.35; // the lowest floors look into haze
    let v = Math.max(near, far);
    v = v + haze * (1 - v);
    // half ordered, half random threshold: edges break into irregular grains, not a checkerboard
    const th = BAYER[((r & 3) << 2) | (xi & 3)] * 0.5 + skyHash(xi + offN, r, 3) * 0.5;
    const lvl = Math.min(4, Math.floor(v * 4 + th * 0.999));
    if (lvl > 0) return 2 + lvl; // cloud tones 3..6
    const h = skyHash(xi + offF, r, 7);
    if (dark > 0.5 && h < 0.006) return -1; // a star in a clear gap
    // clear sky: patches of deeper, greyer blue where the far layer thins out, frayed at the edges
    const deep = (0.5 - f) * 5 + alt * 0.35;
    if (th < deep - 0.35) return 0;
    if (th < deep) return 2;
    return h > 0.985 ? 2 : 1;
  }

  // the cached field: only the rows and columns that some window (or the door) looks through
  let skyField = null;
  let skyFieldKey = "";
  function skyRects() {
    const out = [[7, 116, 5, 8]]; // the door's little window
    for (const p of shop.plants) if (p.deco === "window") out.push([44 + p.x - 74, 38 + p.y - 66, 61, 27]);
    return out;
  }
  function skyFieldFor(now) {
    if (typeof document === "undefined") return null;
    const d = new Date();
    const pal = skyPalette(d);
    const dark = skyNow ? skyNow.dark : 0;
    const rects = skyRects();
    const key = [Math.floor(now / 4200), Math.floor(now / 11000), pal.join(""), W, dark > 0.5, Math.floor(now / 900) % 2,
      rects.map((r) => r.join(",")).join(";")].join("|");
    if (skyField && key === skyFieldKey) return skyField;
    skyFieldKey = key;
    const rows = 172 - SKY_Y0 + 1;
    if (!skyField || skyField.width !== W || skyField.height !== rows) {
      skyField = document.createElement("canvas");
      skyField.width = W;
      skyField.height = rows;
    }
    const ctx = skyField.getContext("2d");
    const img = ctx.createImageData(W, rows);
    const rgb = pal.map(hexRgb);
    const star = hexRgb("#e9e2c4"), star2 = hexRgb("#9ea6c6");
    const twinkle = Math.floor(now / 900) % 2;
    for (const [rx, ry, rw, rh] of rects) {
      for (let y = ry; y < ry + rh; y++) {
        if (y < SKY_Y0 || y > 172) continue;
        for (let x = Math.max(0, rx); x < Math.min(W, rx + rw); x++) {
          const t = skyToneAt(x, y, now, dark);
          const c = t < 0 ? (((x + y) & 1) === twinkle ? star : star2) : rgb[t];
          const i = ((y - SKY_Y0) * W + x) * 4;
          img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return skyField;
  }

  // one sun and one moon for the whole building: low, seen from the 2F window at dawn and dusk,
  // high, seen from the top floors around midday or midnight; only the windows facing them see them
  function skyBodyAt(f) {
    return { x: Math.round(52 + f * 46), y: Math.round(50 - Math.sin(Math.PI * f) * 430) };
  }

  function drawSkyWindow(c, wx, wy, now, wh = 29, p = {}) {
    const { sun, dark, moon, phase, season } = skyNow || (skyNow = skyState(new Date()));
    const ih = wh - 2;
    const bottom = wy + ih; // the last row of sky inside the frame
    // where this pane really is in the sky (the editor preview has no place, so it borrows 2F's)
    const ax = wx + 1 + (Number.isFinite(p.x) ? p.x - 74 : 0);
    const ay = wy + 1 + (Number.isFinite(p.y) ? p.y - 66 : 0);
    R(c, wx, wy, 63, wh, INK);
    c.save();
    c.beginPath();
    c.rect(wx + 1, wy + 1, 61, ih);
    c.clip();

    const field = skyFieldFor(now);
    if (field && Number.isFinite(p.y)) {
      c.drawImage(field, ax, ay - SKY_Y0, 61, ih, wx + 1, wy + 1, 61, ih);
    } else {
      // no canvas to cache into (or a preview): draw the same pixels directly
      const pal = skyPalette(new Date());
      for (let r = 0; r < ih; r++) {
        let run = 0;
        let prev = null;
        for (let i = 0; i <= 61; i++) {
          const t = i < 61 ? skyToneAt(ax + i, ay + r, now, dark) : null;
          const col = t === null ? null : t < 0 ? "#e9e2c4" : pal[t];
          if (col !== prev) {
            if (prev) R(c, wx + 1 + i - run, wy + 1 + r, run, 1, prev);
            prev = col;
            run = 0;
          }
          run++;
        }
      }
    }

    // the sun: a soft disc in a dithered halo, warmer when low
    if (sun > -0.04 && sun < 1.04) {
      const f = Math.min(1, Math.max(0, sun));
      const s = skyBodyAt(f);
      const lx = wx + 1 + (s.x - ax), ly = wy + 1 + (s.y - ay);
      if (lx > wx - 10 && lx < wx + 72 && ly > wy - 10 && ly < bottom + 10) {
        const col = mixHex("#fff8e0", "#ffc89a", (1 - Math.sin(Math.PI * f)) ** 2);
        const halo = mixHex(col, "#ffffff", 0.3);
        for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
          const d2 = i * i + j * j;
          if (d2 <= 36 && d2 > 9 && BAYER[((j & 3) << 2) | (i & 3)] < (1 - d2 / 36) * 0.9) R(c, lx + i, ly + j, 1, 1, halo);
        }
        R(c, lx - 1, ly - 2, 3, 5, col);
        R(c, lx - 2, ly - 1, 5, 3, col);
      }
    } else {
      // the moon in tonight's phase, with a faint dithered ring
      const m = skyBodyAt(moon);
      const lx = wx + 1 + (m.x - ax), ly = wy + 1 + (m.y - ay);
      if (lx > wx - 10 && lx < wx + 72 && ly > wy - 10 && ly < bottom + 10) {
        const k = Math.cos(phase * Math.PI * 2);
        for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
          const d2 = i * i + j * j;
          if (d2 <= 25 && d2 > 9 && BAYER[((j & 3) << 2) | (i & 3)] < (1 - d2 / 25) * 0.6) R(c, lx + i, ly + j, 1, 1, "#4d5a86");
        }
        for (let j = 0; j < 5; j++) {
          for (let i = 0; i < 5; i++) {
            if ((j === 0 || j === 4) && (i === 0 || i === 4)) continue;
            const u = (i - 2) / 2.5;
            const w = Math.sqrt(Math.max(0, 1 - ((j - 2) / 2.5) ** 2));
            const lit = phase < 0.5 ? u > k * w : u < -k * w;
            R(c, lx - 2 + i, ly - 2 + j, 1, 1, lit ? "#f3ecd0" : "#3a4672");
          }
        }
      }
    }

