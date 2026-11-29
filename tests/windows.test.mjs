import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

// Exercise the actual canvas view code without loading DOM/network/game state.
const source = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const skySource = source.slice(source.indexOf("  function sunTimes("), source.indexOf("  function drawHangingVine("));
const calendarSource = source.slice(source.indexOf("  function seasonAt("), source.indexOf("  const nowSeason"));
const strokes = [];
const context = vm.createContext({
  Date, Math, INK: "#26221e", storyOf: () => 0, g: {}, // the scene canvas: drawn to here, windows get only their frame
  R: (_c, x, y, w, h, color) => { assert.ok([x, y, w, h].every(Number.isFinite)); strokes.push(color); },
  canvas: { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {} },
});
vm.runInContext(calendarSource + skySource, context);
const sky = (month, hour) => {
  context.sampleDate = new Date(2026, month, 15, hour);
  return vm.runInContext("skyState(sampleDate)", context);
};

test("window sky follows local hours and calendar months", () => {
  const noon = sky(6, 12), night = sky(6, 0);
  assert.equal(noon.season, "summer");
  assert.equal(noon.dark, 0);
  assert.ok(noon.sun > 0 && noon.sun < 1);
  assert.equal(night.dark, 1);
  assert.ok(night.moon >= 0 && night.moon <= 1);
  assert.notDeepEqual(noon.bands, night.bands);
  for (const [month, season] of [[2, "spring"], [6, "summer"], [9, "autumn"], [0, "winter"]]) {
    assert.equal(sky(month, 12).season, season);
  }
  context.sampleDate = new Date(2026, 10, 15, 17);
  const dusk = vm.runInContext("skyState(sampleDate)", context);
  assert.notDeepEqual(dusk.bands, sky(10, 12).bands);
});

test("seasonal sky draws at midnight, sunrise, noon and sunset without invalid pixels", () => {
  for (const month of [0, 2, 6, 9]) {
    for (const hour of [0, 6, 12, 17, 22]) {
      context.sampleDate = new Date(2026, month, 15, hour);
      strokes.length = 0;
      vm.runInContext("skyNow = skyState(sampleDate); drawSkyWindow(canvas, 43, 37, 2000, 29, {x:74,y:66})", context);
      assert.ok(strokes.length >= 27 + 6); // a run or more on each of the 27 sky rows, plus the frame
      assert.ok(strokes.every((c) => /^#[0-9a-f]{6}$/i.test(c) || /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$/.test(c)), strokes.find((c) => !/^#/.test(c)));
    }
  }
});

test("indoor night preference does not change the window view", () => {
  assert.doesNotMatch(skySource, /isNight\(|nightPref/);
  context.sampleDate = new Date(2026, 6, 15, 12);
  const before = vm.runInContext("skyState(sampleDate)", context);
  context.nightPref = true;
  context.isNight = () => true;
  const after = vm.runInContext("skyState(sampleDate)", context);
  assert.deepEqual(after, before);
});
