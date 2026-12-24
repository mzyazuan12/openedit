import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, US, mainTrack } from "../src/engine/project.js";
import { addMaterial, addClip, updateSegment } from "../src/engine/ops.js";
import { resolveFrame, sourceTimeAt } from "../src/engine/resolve.js";
import { valueAt, bezier, setKey } from "../src/engine/keyframes.js";
import { History } from "../src/engine/history.js";

test("keyframes interpolate with easing", () => {
  const list = [{ t: 0, v: 0, ease: "linear" }, { t: 100, v: 10 }];
  assert.equal(valueAt(list, 50), 5);
  assert.equal(valueAt(list, -5), 0);
  assert.equal(valueAt(list, 500), 10);
  assert.deepEqual(valueAt([{ t: 0, v: [0, 0, 0] }, { t: 10, v: [1, 2, 3] }], 5), [0.5, 1, 1.5]);
  const ease = bezier(0.25, 0.1, 0.25, 1);
  assert.ok(Math.abs(ease(0.5) - 0.8024) < 0.01);
  const map = setKey(setKey({}, "opacity", 0, 1), "opacity", 1_000_000, 0);
  assert.equal(map.opacity.length, 2);
});

test("source time with speed, reverse, freeze and curve", () => {
  const seg = { start: 1 * US, duration: 4 * US, sourceStart: 2 * US, speed: 2 };
  assert.equal(sourceTimeAt(seg, 2 * US), 4 * US);
  assert.equal(sourceTimeAt({ ...seg, reverse: true }, 1 * US), 2 * US + 8 * US - 1);
  assert.equal(sourceTimeAt({ ...seg, freeze: true }, 3 * US), 2 * US);
  const curve = { ...seg, speed: 1, speedCurve: [{ t: 0, v: 1 }, { t: 1, v: 1 }] };
  assert.ok(Math.abs(sourceTimeAt(curve, 3 * US) - 4 * US) < 10);
  const ramp = { ...seg, speed: 1, speedCurve: [{ t: 0, v: 0.5 }, { t: 1, v: 1.5 }] };
  const end = sourceTimeAt(ramp, 5 * US);
  assert.ok(Math.abs(end - 6 * US) < 10, "a curve still uses the whole span");
  assert.ok(sourceTimeAt(ramp, 3 * US) < 4 * US, "slow start shows less source by the middle");
});

test("layers: main first, overlays above, transitions, effects, audio", () => {
  let project = createProject();
  const a = createMaterial("video", { duration: 5 * US, hasAudio: true });
  const b = createMaterial("video", { duration: 5 * US, hasAudio: false });
  const t = createMaterial("text", { text: "Hi" });
  const fx = createMaterial("effect", { effectId: "glitch" });
  for (const m of [a, b, t, fx]) project = addMaterial(project, m);
  let r = addClip(project, a.id);
  const first = r.segmentId;
  r = addClip(r.project, b.id);
  r = addClip(r.project, t.id, { at: 0, duration: 3 * US });
  r = addClip(r.project, fx.id, { at: 0, duration: 10 * US });
  project = updateSegment(r.project, first, { transition: { id: "mix", duration: 1 * US } });
  assert.equal(mainTrack(project).segments[1].start, 4 * US);

  const frame = resolveFrame(project, 1 * US);
  assert.deepEqual(frame.layers.map((l) => l.type), ["media", "text", "effect"].sort((x, y) => ["media", "text", "effect"].indexOf(x) - ["media", "text", "effect"].indexOf(y)));
  assert.equal(frame.audio.length, 1);

  const mid = resolveFrame(project, 4.5 * US);
  const transition = mid.layers.find((l) => l.type === "transition");
  assert.ok(transition);
  assert.ok(Math.abs(transition.progress - 0.5) < 1e-9);
  assert.equal(transition.to.sourceTime, 0.5 * US);
});

test("history merges slider drags and undoes", () => {
  const h = new History({ v: 0 });
  h.push({ v: 1 }, { mergeKey: "x" });
  h.push({ v: 2 }, { mergeKey: "x" });
  h.push({ v: 3 });
  assert.equal(h.past.length, 2);
  assert.equal(h.undo().v, 2);
  assert.equal(h.undo().v, 0);
  assert.equal(h.redo().v, 2);
});
