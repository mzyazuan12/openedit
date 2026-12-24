import test from "node:test";
import assert from "node:assert/strict";
import { SPEED_PRESETS, CUSTOM_CURVE, presetOf } from "../src/renderer/timeline/speedPresets.js";
import { trackHeight, trackLayout, toDb, fromDb, LANE_ROW } from "../src/renderer/timeline/geometry.js";
import { curveAverage, curveSpeedAt } from "../src/engine/resolve.js";

test("speed presets are ordered, in range and recognised", () => {
  assert.deepEqual(SPEED_PRESETS.map((p) => p.name), ["Montage", "Hero", "Bullet", "Jump cut", "Flash in", "Flash out"]);
  for (const preset of SPEED_PRESETS) {
    assert.equal(preset.points[0].t, 0);
    assert.equal(preset.points.at(-1).t, 1);
    preset.points.forEach((p, i) => {
      assert.ok(p.v >= 0.1 && p.v <= 10);
      if (i) assert.ok(p.t > preset.points[i - 1].t);
      assert.ok(Math.abs(curveSpeedAt(preset.points, p.t) - p.v) < 1e-6);
    });
    assert.ok(curveAverage(preset.points) > 0);
    assert.equal(presetOf(structuredClone(preset.points)), preset.id);
  }
  assert.equal(presetOf(null), "none");
  assert.equal(presetOf(CUSTOM_CURVE), "custom");
});

test("track heights and the keyframe lane room", () => {
  const main = { id: "m", kind: "video", main: true, segments: [{ id: "s", keyframes: { opacity: [{ t: 0, v: 1 }], volume: [{ t: 0, v: 1 }] } }] };
  const audio = { id: "a", kind: "audio", segments: [] };
  assert.ok(trackHeight({ ...main, height: "short" }) < trackHeight(main));
  assert.ok(trackHeight({ ...main, height: "tall" }) > trackHeight(main));
  assert.equal(trackHeight({ ...main, height: 100 }), 100);
  const closed = trackLayout([main, audio], {}, 300);
  const open = trackLayout([main, audio], { s: true }, 300);
  assert.equal(open.rows[0].lane, 2 * LANE_ROW);
  assert.ok(open.rows[1].top - open.rows[0].top > closed.rows[1].top - closed.rows[0].top);
});

test("the volume line maps gain to decibels and back", () => {
  assert.equal(toDb(1), 0);
  assert.equal(toDb(0), -60);
  assert.equal(fromDb(-60), 0);
  assert.ok(Math.abs(fromDb(20) - 10) < 1e-9);
  assert.equal(toDb(100), 20);
});
