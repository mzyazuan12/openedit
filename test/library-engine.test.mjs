import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, findSegment, US } from "../src/engine/project.js";
import * as ops from "../src/engine/ops.js";
import { applyKeyframes } from "../src/engine/keyframes.js";
import { MOTION_PRESETS, applyMotion, motionKeyframes } from "../src/engine/library/motion.js";
import { applyPreset, capturePreset } from "../src/engine/library/presets.js";
import { LIBRARY_GROUPS, assetSize, countdownNumber, frameTimeline, repeatsFor } from "../src/engine/library/generators.js";
import { ANIMATED, SHAPES } from "../src/engine/library/stickers.js";

function add(project, kind, fields = {}, options = {}) {
  const material = createMaterial(kind, { duration: kind === "video" ? 10 * US : undefined, width: 1920, height: 1080, ...fields });
  const result = ops.addClip(ops.addMaterial(project, material), material.id, options);
  return { project: result.project, id: result.segmentId };
}

test("motion presets write keyframes that keep the frame covered", () => {
  const { project, id } = add(createProject(), "video");
  const segment = findSegment(project, id).segment;
  for (const preset of MOTION_PRESETS) {
    const keys = motionKeyframes(segment, preset.id);
    for (const list of Object.values(keys)) {
      assert.ok(list.every((k, i) => Number.isFinite(k.v) && k.t >= 0 && k.t <= segment.duration && (!i || k.t >= list[i - 1].t)), preset.id);
    }
    if (!/pan|ken|shake/.test(preset.id)) continue;
    for (let t = 0; t <= segment.duration; t += segment.duration / 40) {
      const { transform } = applyKeyframes({ ...segment, keyframes: keys }, t);
      const spare = transform.scale - 1 + 1e-6;
      assert.ok(Math.abs(transform.x) <= spare && Math.abs(transform.y) <= spare, `${preset.id} shows an edge at ${t}`);
    }
  }
});

test("motion presets are relative to the clip and can be removed", () => {
  let { project, id } = add(createProject(), "video");
  project = ops.updateSegment(project, id, { transform: { ...findSegment(project, id).segment.transform, scale: 2, x: 0.5 }, keyframes: { opacity: [{ t: 0, v: 1 }] } });
  const moved = applyMotion(project, [id], "pan-left");
  const keys = findSegment(moved, id).segment.keyframes;
  assert.equal(keys["transform.scale"][0].v, 2.5);
  assert.equal(keys["transform.x"][0].v, 0.74);
  assert.ok(keys.opacity, "other keyframes stay");
  assert.deepEqual(Object.keys(findSegment(applyMotion(moved, [id], null), id).segment.keyframes), ["opacity"]);
});

test("presets move a look from one clip to another", () => {
  let project = createProject();
  const a = add(project, "video");
  const b = add(a.project, "video");
  project = ops.updateSegment(b.project, a.id, { adjust: { brightness: 20 }, effects: [{ id: "glitch", params: {} }], animations: { in: { id: "in-fade", duration: 60 * US }, out: null, combo: null } });
  for (const kind of ["adjust", "effects", "animation", "transform"]) {
    const values = capturePreset(project, a.id, kind);
    assert.ok(values, kind);
    const result = applyPreset(project, [b.id], { kind, values });
    assert.equal(result.count, 1);
    project = result.project;
  }
  const target = findSegment(project, b.id).segment;
  assert.equal(target.adjust.brightness, 20);
  assert.equal(target.effects[0].id, "glitch");
  assert.equal(target.animations.in.duration, target.duration, "animation is shortened to the clip");
  assert.equal(capturePreset(project, a.id, "text"), null);
});

test("untouched clips offer nothing to save and text presets only fit text", () => {
  const video = add(createProject(), "video");
  for (const kind of ["adjust", "effects", "animation", "text"]) assert.equal(capturePreset(video.project, video.id, kind), null, kind);
  const text = add(video.project, "text", { text: "Hi", style: { size: 90, stroke: { color: "#000000", width: 4 } } });
  const values = capturePreset(text.project, text.id, "text");
  assert.equal(values.style.size, 90);
  assert.equal(applyPreset(text.project, [video.id], { kind: "text", values }).count, 0);
});

test("catalogue ids are unique and sizes are even", () => {
  for (const list of [LIBRARY_GROUPS.flatMap((g) => g.items), SHAPES, ANIMATED]) {
    assert.equal(new Set(list.map((i) => i.id)).size, list.length);
  }
  for (const canvas of [{ width: 1920, height: 1080 }, { width: 1125, height: 2436 }, { width: 2538, height: 1080 }]) {
    const size = assetSize(canvas, 1280);
    assert.ok(size.width % 2 === 0 && size.height % 2 === 0 && Math.max(size.width, size.height) <= 1280);
  }
});

test("countdown and animation timing", () => {
  assert.deepEqual([0, 0.99, 1, 2.5, 3].map((t) => countdownNumber(3, t)), [3, 3, 2, 1, 1]);
  assert.deepEqual(frameTimeline([100_000, 200_000], 10), [0, 1, 1]);
  assert.equal(frameTimeline([0, 0], 30).length, 6, "a zero delay counts as 100 ms");
  assert.equal(repeatsFor(2, 24), 12);
  assert.equal(repeatsFor(0.001, 12), 100);
});
