// Turn any picture into a small pixel drawing: the 13 x 20 hand-drawn character in the shop,
// and the 16 x 16 avatar in the design prototype. Pure maths over RGBA pixels, so node tests
// can run it too; fromImage() is the browser helper.
//
//   PXIZE.convert(rgba, srcW, srcH, opts) -> { idx, palette, bgHex }
//     idx: w*h palette indices, -1 = empty.  palette: hex colours (null entries are never used).
//   PXIZE.fromImage(img, opts)            -> same, after centre-cropping img to w : h
//
// opts: w, h (out size, default 16); palette (hex list); ink (index of the outline colour);
//   adaptive (true: replace the palette slots after the ink with colours taken from the picture);
//   colors (keep the N most used, 0 = all); removeBg; outline; contrast; saturation; bgTolerance.
//
// Steps: area-average down -> find a flat background from the border and flood it away ->
// a little more contrast and saturation (reads better at this size) -> nearest colour in Lab ->
// keep the N most used -> 1px ink outline around the subject.
(() => {
  "use strict";

  // ---------- colour maths ----------
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgbHex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  function lab([r, g, b]) {
    const R = lin(r), G = lin(g), B = lin(b);
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
    const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
    const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
    const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  // contrast around mid grey, then saturation around the pixel's own luma
  function punch([r, g, b], contrast, sat) {
    const c = (v) => (v - 128) * contrast + 128;
    r = c(r); g = c(g); b = c(b);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const s = (v) => Math.max(0, Math.min(255, l + (v - l) * sat));
    return [s(r), s(g), s(b)];
  }

  // median cut: split the box with the widest channel at its median until there are n boxes
  function medianCut(pts, n) {
    let boxes = [pts];
    while (boxes.length < n) {
      let bi = -1, bch = 0, bw = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        for (let ch = 0; ch < 3; ch++) {
          let lo = 255, hi = 0;
          for (const p of b) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
          if (hi - lo > bw) { bw = hi - lo; bi = i; bch = ch; }
        }
      });
      if (bi < 0 || bw < 8) break; // nothing left worth splitting
      const b = boxes[bi].slice().sort((p, q) => p[bch] - q[bch]);
      const m = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
    }
    return boxes.filter((b) => b.length).map((b) => [0, 1, 2].map((ch) => b.reduce((s, p) => s + p[ch], 0) / b.length));
  }

  // ---------- main ----------
  function convert(rgba, sw, sh, opts = {}) {
    const o = { w: 16, h: 16, palette: null, ink: 1, adaptive: false, colors: 8, removeBg: true, outline: true,
      contrast: 1.12, saturation: 1.25, bgTolerance: 18, ...opts };
    const W = o.w, H = o.h, NN = W * H;
    const palette = o.palette.slice();

    // 1. area average, alpha-weighted so transparent edges do not go grey
    const cells = [];
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const x0 = Math.floor((cx * sw) / W), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * sw) / W));
      const y0 = Math.floor((cy * sh) / H), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * sh) / H));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * sw + x) * 4, al = rgba[i + 3] / 255;
        r += rgba[i] * al; g += rgba[i + 1] * al; b += rgba[i + 2] * al; a += al; n++;
      }
      cells.push(a > 0 ? { rgb: [r / a, g / a, b / a], alpha: a / n } : { rgb: [255, 255, 255], alpha: 0 });
    }
    const empty = cells.map((c) => c.alpha < 0.5);

    // 2. background: the median colour of the picture's outer ring; when most of the ring is close
    //    to it, flood from the edges through matching cells
    let bgRgb = null;
    if (o.removeBg) {
      const ring = [];
      const add = (x, y) => { const i = (y * sw + x) * 4; if (rgba[i + 3] > 128) ring.push([rgba[i], rgba[i + 1], rgba[i + 2]]); };
      for (let x = 0; x < sw; x++) { add(x, 0); add(x, sh - 1); }
      for (let y = 1; y < sh - 1; y++) { add(0, y); add(sw - 1, y); }
      if (ring.length) {
        const med = [0, 1, 2].map((ch) => ring.map((p) => p[ch]).sort((a, b) => a - b)[ring.length >> 1]);
        const mLab = lab(med), tol = o.bgTolerance ** 2;
        if (ring.filter((p) => d2(lab(p), mLab) < tol).length / ring.length > 0.6) {
          bgRgb = med;
          const seen = new Array(NN).fill(false);
          const q = [];
          for (let x = 0; x < W; x++) q.push(x, (H - 1) * W + x);
          for (let y = 0; y < H; y++) q.push(y * W, y * W + W - 1);
          while (q.length) {
            const i = q.pop();
            if (seen[i]) continue;
            seen[i] = true;
            if (!empty[i] && d2(lab(cells[i].rgb), mLab) > tol * 1.6) continue;
            empty[i] = true;
            const x = i % W, y = (i / W) | 0;
            if (x > 0) q.push(i - 1);
            if (x < W - 1) q.push(i + 1);
            if (y > 0) q.push(i - W);
            if (y < H - 1) q.push(i + W);
          }
        }
      }
      // nothing left: the "background" was the subject, so keep it all
      if (empty.every(Boolean)) { bgRgb = null; cells.forEach((c, i) => { empty[i] = c.alpha < 0.5; }); }
    }

    const punched = cells.map((c) => punch(c.rgb, o.contrast, o.saturation));

    // 3. adaptive: the slots after the ink take colours from the picture itself
    if (o.adaptive) {
      const slots = palette.map((c, i) => i).filter((i) => palette[i] && i !== o.ink);
      const want = Math.min(slots.length, o.colors || slots.length);
      const pts = punched.filter((_, i) => !empty[i]);
      medianCut(pts, want).forEach((c, k) => { palette[slots[k]] = rgbHex(c); });
    }

    // 4. nearest colour
    const pool = palette.map((c, i) => i).filter((i) => palette[i]);
    const plab = palette.map((c) => c && lab(hexRgb(c)));
    const labs = punched.map(lab);
    const nearest = (l, from) => { let best = from[0], bd = Infinity; for (const i of from) { const d = d2(l, plab[i]); if (d < bd) { bd = d; best = i; } } return best; };
    let idx = labs.map((l, i) => (empty[i] ? -1 : nearest(l, pool)));

    // 5. keep the most used colours only (adaptive already chose that many)
    if (!o.adaptive && o.colors && o.colors < pool.length) {
      const count = {};
      idx.forEach((v) => { if (v >= 0) count[v] = (count[v] || 0) + 1; });
      const keep = Object.keys(count).map(Number).sort((a, b) => count[b] - count[a]).slice(0, o.colors);
      if (keep.length) idx = labs.map((l, i) => (empty[i] ? -1 : nearest(l, keep)));
    }

    // 6. outline: empty cells next to the subject become ink
    if (o.outline && idx.includes(-1)) {
      const solid = (j) => idx[j] >= 0;
      idx = idx.map((v, i) => {
        if (v >= 0) return v;
        const x = i % W, y = (i / W) | 0;
        return (x > 0 && solid(i - 1)) || (x < W - 1 && solid(i + 1)) || (y > 0 && solid(i - W)) || (y < H - 1 && solid(i + W)) ? o.ink : -1;
      });
    }

    return { idx, palette, bgHex: bgRgb ? rgbHex(bgRgb) : null };
  }

  // nearest of a short list of hex colours (e.g. picking a background swatch)
  function closestHex(hex, list) {
    if (!hex) return list[0];
    const l = lab(hexRgb(hex));
    return list.reduce((a, b) => (d2(lab(hexRgb(b)), l) < d2(lab(hexRgb(a)), l) ? b : a));
  }

  // browser: centre-crop to w : h, draw at 8x the output size, convert
  function fromImage(img, opts = {}) {
    const w = opts.w || 16, h = opts.h || 16, sw = w * 8, sh = h * 8;
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const scale = opts.fit === "contain" ? Math.min(sw / iw, sh / ih) : Math.max(sw / iw, sh / ih);
    const dw = iw * scale, dh = ih * scale;
    const cv = document.createElement("canvas");
    cv.width = sw;
    cv.height = sh;
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, (sw - dw) / 2, (sh - dh) / 2, dw, dh);
    return convert(g.getImageData(0, 0, sw, sh).data, sw, sh, opts);
  }

  // read a File into something fromImage() can draw; null when it is not a usable picture
  async function decode(file) {
    if (!file || !/^image\//.test(file.type) || file.size > 15 * 1024 * 1024) return null;
    try { return await createImageBitmap(file); } catch { return null; }
  }

  const api = { convert, fromImage, decode, closestHex };
  if (typeof window !== "undefined") window.PXIZE = api;
  if (typeof module !== "undefined") module.exports = api;
})();
