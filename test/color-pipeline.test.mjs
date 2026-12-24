// Pure maths and project edits behind the colour, mask and retouch tools.
import test from "node:test";
import assert from "node:assert/strict";

import { colorPlan } from "../src/engine/effects/color/_plan.js";
import { evaluateCurve, curveFromAnchors, curveAnchors, curvesTexture, hslTexture, hslDeltas, bandWeight, puckToRgb, rgbToPuck, primaryUniforms, IDENTITY_CURVE } from "../src/engine/effects/color/_math.js";
import { autoLevels, autoCorrection, labStats, neutralBalance } from "../src/engine/effects/color/_analysis.js";
import { parse3dlLut, parseLut } from "../src/engine/effects/filter/lut.js";
import { getEffect } from "../src/engine/effects/index.js";
import { penPathData, hasMatte } from "../src/engine/effects/mask/_matte.js";
import { createProject, createMaterial, findSegment, DEFAULT_ADJUST, US } from "../src/engine/project.js";
import * as ops from "../src/engine/ops.js";
import { patchSegment, writeSegment, resetSegment, toggleKeys, neighbourKeys, makeMask, setAdjustEverywhere, portableAdjust, isVisualSegment, MASK_SHAPES } from "../src/renderer/color/model.js";
import { toFrame, fromFrame, pointToFrame, frameToPoint, outlinePath } from "../src/renderer/color/maskGeometry.js";
import { findPatch, patchAt } from "../src/renderer/color/tracker.js";

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("identity settings produce no passes", () => {
  assert.deepEqual(colorPlan({ ...DEFAULT_ADJUST }), []);
  assert.deepEqual(colorPlan({ ...DEFAULT_ADJUST, curves: { all: [...IDENTITY_CURVE] }, hsl: { red: { h: 0 }, picks: [] }, wheels: { primary: {}, log: {} }, lut: { materialId: null }, auto: { on: false }, correct: { on: false }, match: { on: false } }), []);
});

test("passes run in the reference order and groups can be switched off", () => {
  const adjust = {
    ...DEFAULT_ADJUST,
    brightness: 10, sharpen: 20, clarity: 30, dehaze: 40,
    curves: { red: curveFromAnchors([[0, 0], [0.5, 0.7], [1, 1]]) },
    wheels: { primary: { lift: { y: 0.2 } }, log: { shadows: { r: 0.2 } } },
    hsl: { blue: { s: 50 } },
    lut: { materialId: "m", intensity: 100 },
    correct: { on: true, intensity: 80, values: { brightness: 5 } },
    match: { on: true, source: { mean: [1, 2, 3], std: [1, 1, 1] }, target: { mean: [1, 2, 3], std: [1, 1, 1] } },
    auto: { on: true, black: [0, 0, 0], white: [1, 1, 1], gamma: [1, 1, 1] },
  };
  const names = (plan) => plan.map((p) => (p.id === "adjust" ? (p.params.clarity ? "clarity" : p.params.sharpen ? "detail" : "basic") : p.id));
  assert.deepEqual(names(colorPlan(adjust)), ["curves", "wheels", "logwheels", "basic", "detail", "dehaze", "hsl", "clarity", "lut", "basic", "match", "levels"]);
  assert.deepEqual(names(colorPlan({ ...adjust, off: { basic: true, curves: true, wheels: true, hsl: true, lut: true } })), ["basic", "match", "levels"]);
  for (const pass of colorPlan(adjust)) assert.ok(getEffect(pass.category, pass.id), `${pass.category}/${pass.id}`);
});

test("curves: identity, anchors and end behaviour", () => {
  for (const x of [0, 0.13, 0.5, 0.87, 1]) near(evaluateCurve(IDENTITY_CURVE, x), x, 1e-4);
  const curve = curveFromAnchors([[0, 0], [0.5, 0.8], [1, 1]]);
  assert.equal(curve.length, 14);
  assert.deepEqual(curveAnchors(curve), [[0, 0], [0.5, 0.8], [1, 1]]);
  near(evaluateCurve(curve, 0.5), 0.8);
  assert.equal(curveFromAnchors(Array.from({ length: 40 }, (_, i) => [i / 39, i / 39])).length, 25 * 6 - 4);
  const lifted = curveFromAnchors([[0.2, 0.2], [0.8, 0.8]]);
  near(evaluateCurve(lifted, 0), 0, 1e-3);
  near(evaluateCurve(lifted, 1), 1, 1e-3);
  const texture = curvesTexture({ red: curve });
  assert.equal(texture.data.length, 1024);
  assert.equal(texture.data[128 * 4 + 1], 128);
  assert.ok(texture.data[128 * 4] > 195);
});

test("HSL bands and picked colours", () => {
  assert.equal(bandWeight([315, 330, 5, 20], 350), 1);
  assert.equal(bandWeight([315, 330, 5, 20], 180), 0);
  near(bandWeight([315, 330, 5, 20], 322.5), 0.5);
  const [h, s, l] = hslDeltas({ green: { h: 100, s: 100, l: 27 } }, 110);
  near(h, 30);
  near(s, 1);
  near(l, 0.1);
  assert.deepEqual(hslDeltas({ green: { h: 100 } }, 0), [0, 0, 0]);
  assert.ok(hslDeltas({ picks: [{ color: "#ff0000", s: 80 }] }, 0)[1] > 0.7);
  assert.deepEqual([...hslTexture({}).data.slice(0, 4)], [128, 128, 128, 255]);
});

test("wheel puck maps to RGB and back", () => {
  const rgb = puckToRgb(0.5, 0, {});
  near(rgb.r, 0.5);
  near(rgb.g, -0.25);
  near(rgb.b, -0.25);
  const [x, y] = rgbToPuck(puckToRgb(-0.2, 0.3, {}));
  near(x, -0.2);
  near(y, 0.3);
  const uniforms = primaryUniforms({});
  assert.deepEqual(uniforms.u_lift, [0, 0, 0]);
  assert.deepEqual(uniforms.u_gamma, [1, 1, 1]);
  assert.equal(uniforms.u_gainS, 1);
});

const image = (fn, n = 64) => {
  const data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) data.set([...fn(x, y), 255], (y * n + x) * 4);
  return data;
};

test("auto levels, colour correction and colour statistics", () => {
  const flat = image((x) => [80 + x, 70 + x, 60 + x]);
  const levels = autoLevels(flat);
  assert.ok(levels.black[0] > 0.1 && levels.white[0] < 0.9);
  const fix = autoCorrection(flat);
  assert.ok(fix.temperature < 0, "a warm frame is cooled");
  assert.ok(fix.contrast > 0, "a flat frame gains contrast");
  assert.ok(Object.values(fix).every((v) => Number.isInteger(v) && Math.abs(v) <= 100));
  const neutral = neutralBalance([0.5, 0.5, 0.5]);
  near(neutral.temperature, 0, 0.01);
  near(neutral.tint, 0, 0.01);
  const stats = labStats(image(() => [128, 128, 128]));
  near(stats.mean[1], 0, 0.5);
  near(stats.std[0], 0, 0.5);
});

test(".3dl files are read with blue fastest", () => {
  const rows = ["# test", "0 1023"];
  for (let r = 0; r < 2; r += 1) for (let g = 0; g < 2; g += 1) for (let b = 0; b < 2; b += 1) rows.push(`${r * 4095} ${g * 4095} ${b * 4095}`);
  const lut = parse3dlLut(rows.join("\n"));
  assert.equal(lut.size, 2);
  // Internal layout is red fastest: entry 1 is pure red.
  assert.deepEqual([...lut.data.slice(3, 6)], [1, 0, 0]);
  assert.equal(parseLut(rows.join("\n")).size, 2);
  assert.equal(parseLut("LUT_3D_SIZE 2\n" + "0 0 0\n".repeat(8)).size, 2);
  assert.throws(() => parse3dlLut("1 2 3\n4 5 6"), /not a cube/);
});

test("mask objects carry every field and drawn masks know when they are empty", () => {
  assert.equal(MASK_SHAPES.length, 10);
  const keys = Object.keys(makeMask("circle")).sort();
  for (const [id] of MASK_SHAPES) {
    assert.deepEqual(Object.keys(makeMask(id)).sort(), keys);
    assert.ok(getEffect("mask", id), id);
  }
  const circle = makeMask("circle", { width: 1920, height: 1080 });
  near(circle.size[0] * 1920, circle.size[1] * 1080, 1e-6);
  assert.equal(hasMatte(makeMask("pen")), false);
  assert.equal(hasMatte(makeMask("brush")), false);
  assert.equal(hasMatte(makeMask("text")), true);
  const path = [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0.5, 1, 0.5, 1, 0.5, 1];
  assert.match(penPathData(path, 100, 100), /^M 0 0 C .* Z$/);
  assert.equal(hasMatte({ ...makeMask("pen"), path, closed: true }), true);
});

test("player geometry round trips through transforms", () => {
  const box = { cx: 300, cy: 200, width: 200, height: 100, rotation: 30, flipH: true, flipV: false };
  const [x, y] = toFrame(box, fromFrame(box, [40, 70]));
  near(x, 40);
  near(y, 70);
  const mask = { ...makeMask("pen"), center: [0.6, 0.4], size: [0.5, 2], rotation: 45 };
  const [u, v] = frameToPoint(mask, 200, 100, pointToFrame(mask, 200, 100, [0.2, 0.9]));
  near(u, 0.2);
  near(v, 0.9);
  for (const [id] of MASK_SHAPES) assert.ok(!outlinePath(makeMask(id), 200, 100).includes("NaN"), id);
});

test("template tracking finds a moved patch", () => {
  const frame = (dx, dy) => Float32Array.from({ length: 80 * 60 }, (_, i) => {
    const x = (i % 80) - dx;
    const y = Math.floor(i / 80) - dy;
    return (x - 30) ** 2 + (y - 30) ** 2 < 64 ? 200 + ((x + y) % 7) * 5 : 30 + ((x * 3 + y) % 11);
  });
  const template = patchAt(frame(0, 0), 80, 60, 30, 30, 20, 20);
  const found = findPatch(frame(6, -4), 80, 60, template, 20, 20, 30, 30, 10);
  assert.equal(found.x, 36);
  assert.equal(found.y, 26);
  assert.ok(found.score > 0.9);
});

function projectWithClips() {
  let project = createProject();
  const material = createMaterial("video", { width: 1920, height: 1080, duration: 4 * US, path: "a.mp4" });
  project = ops.addMaterial(project, material);
  const a = ops.addClip(project, material.id);
  const b = ops.addClip(a.project, material.id);
  return { project: b.project, a: a.segmentId, b: b.segmentId };
}

test("writing, keyframing and resetting segment values", () => {
  const { project, a } = projectWithClips();
  const next = patchSegment(project, a, (s) => writeSegment(s, { "adjust.hsl.red.s": 40, "mask": makeMask("circle") }, 0));
  let segment = findSegment(next, a).segment;
  assert.equal(segment.adjust.hsl.red.s, 40);
  assert.equal(findSegment(project, a).segment.adjust.hsl, undefined, "the old project is untouched");
  segment = toggleKeys(segment, ["adjust.brightness"], 0);
  segment = writeSegment(segment, { "adjust.brightness": 30 }, US);
  assert.equal(segment.keyframes["adjust.brightness"].length, 2);
  assert.deepEqual(neighbourKeys(segment, ["adjust.brightness"], US), { prev: 0, next: null });
  segment = toggleKeys(toggleKeys(segment, ["adjust.brightness"], US), ["adjust.brightness"], 0);
  assert.equal(segment.keyframes["adjust.brightness"], undefined);
  assert.equal(segment.adjust.brightness, 0);
  segment = resetSegment(toggleKeys(segment, ["mask.center"], 0), { "mask.center": [0.5, 0.5], "adjust.hsl": {} });
  assert.equal(segment.keyframes["mask.center"], undefined);
  assert.deepEqual(segment.adjust.hsl, {});
});

test("apply to all copies the look but not per-clip measurements or masks", () => {
  const { project, a, b } = projectWithClips();
  const next = patchSegment(project, a, (s) => writeSegment(s, { "adjust.contrast": 25, "adjust.mask": makeMask("circle"), "adjust.auto": { on: true } }, 0));
  const look = portableAdjust(findSegment(next, a).segment, 0);
  assert.equal(look.mask, undefined);
  assert.equal(look.auto, undefined);
  const all = setAdjustEverywhere(next, look, (p, track, s) => s.id !== a && isVisualSegment(p, track, s));
  assert.equal(findSegment(all, b).segment.adjust.contrast, 25);
  assert.equal(findSegment(all, a).segment.adjust.mask.id, "circle");
});
