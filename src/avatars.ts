// A forum avatar is one of the preset keys, or a 16 x 16 drawing: "c:" + background (one of AV_BGS, no #)
// + ":" + 256 palette letters ("." = empty). Keep in step with PX.PAL in public/pixel-icons.js.
export const AV_PRESETS = ["bud", "leaf", "bee", "chick", "cloud", "snail", "bug", "shroom"];
export const AV_BGS = ["ffe3ea", "fff3c4", "e3f4d6", "dcefff", "ece4ff", "f4efe6"];
const AV_DRAWING = /^c:([0-9a-f]{6}):([.kwmsSgGlbBcrRpPyYoOnNvV]{256})$/;
export function cleanAv(v: unknown): string {
  if (typeof v !== "string") return "";
  if (AV_PRESETS.includes(v)) return v;
  const m = AV_DRAWING.exec(v);
  return m && AV_BGS.includes(m[1]) && /[^.]/.test(m[2]) ? v : "";
}
