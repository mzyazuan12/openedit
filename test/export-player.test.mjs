import test from "node:test";
import assert from "node:assert/strict";
import { canvasRect, clampPan, clipBox, fittedSize, insideBox, snapAngle, snapMove, snapZoom, transformPatch } from "../src/renderer/player/geometry.js";
import { chroma, histogram, intensity, parade, toTenBit, vectorPoint, vectorscope, waveform, LEVELS } from "../src/renderer/scopes/math.js";

const canvas = { width: 1920, height: 1080 };

test("the picture is fitted, zoomed and panned inside the viewport", () => {
  assert.deepEqual(canvasRect(960, 600, canvas), { left: 0, top: 30, width: 960, height: 540 });
  const zoomed = canvasRect(960, 600, canvas, 2, { x: 5000, y: -10 });
  assert.equal(zoomed.width, 1920);
  assert.equal(zoomed.left, 0, "cannot drag past the left edge");
  assert.equal(zoomed.top, -250);
  assert.deepEqual(clampPan({ x: 40, y: 40 }, 100, 100, 50, 50), { x: 0, y: 0 });
});

test("zoom slider has a detent at 100 percent and stays in range", () => {
  assert.equal(snapZoom(104), 1);
  assert.equal(snapZoom(96), 1);
  assert.equal(snapZoom(110), 1.1);
  assert.equal(snapZoom(5), 0.5);
  assert.equal(snapZoom(999), 4);
});

test("clip boxes, hit testing and snapping", () => {
  const rect = { left: 0, top: 0, width: 960, height: 540 };
  const natural = fittedSize({ width: 1280, height: 720 }, {}, canvas);
  assert.deepEqual(natural, [1920, 1080]);
  const segment = { transform: { x: 0.5, y: 0, scale: 0.5, rotation: 0 } };
  const box = clipBox(segment, natural, canvas, rect, 0);
  assert.deepEqual(box, { cx: 720, cy: 270, width: 480, height: 270, rotation: 0, ox: 0, oy: 0 });
  // A text's visible box sits 100 px right of its own centre, turned with the clip.
  const text = clipBox({ transform: { scale: 1, rotation: 90 } }, [200, 80, 100, 0], canvas, rect, 0);
  assert.deepEqual([text.cx, text.cy].map(Math.round), [480, 320]);
  assert.equal(insideBox(box, 500, 270), true);
  assert.equal(insideBox(box, 470, 270), false);
  assert.equal(insideBox({ ...box, rotation: 90 }, 720, 40), true);
  // 3 px off the centre snaps to it, and the left edge snaps to the canvas edge.
  assert.deepEqual(snapMove({ ...box, cx: 483, cy: 200 }, rect), { cx: 480, cy: 200, guideX: 480, guideY: null });
  assert.equal(snapMove({ ...box, cx: 243, cy: 200 }, rect).cx, 240);
  assert.equal(snapMove({ ...box, cx: 300, cy: 200 }, rect).guideX, null);
});

test("rotation is magnetic near cardinal angles", () => {
  assert.equal(snapAngle(92), 90);
  assert.equal(snapAngle(-3.9), -0);
  assert.equal(snapAngle(85.94), 85.9);
});

test("moving an animated property writes a keyframe", () => {
  const plain = transformPatch({ transform: { x: 0 } }, { x: 0.25, y: 0 }, 100);
  assert.deepEqual(plain, { transform: { x: 0.25, y: 0 } });
  const keyed = { transform: {}, keyframes: { "transform.x": [{ t: 0, v: 0 }] } };
  const patch = transformPatch(keyed, { x: 0.5, y: 0.1 }, 500_000);
  assert.deepEqual(patch.transform, { y: 0.1 });
  assert.deepEqual(patch.keyframes["transform.x"].map((k) => [k.t, k.v]), [[0, 0], [500_000, 0.5]]);
});

// A 4 × 2 picture: left half black, right half white.
const split = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255].concat([0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]));

test("waveform and parade count levels per column", () => {
  const counts = waveform(split, 4, 2, 2);
  assert.equal(counts[0], 4);
  assert.equal(counts[LEVELS + 255], 4);
  assert.equal(counts.reduce((a, b) => a + b, 0), 8);
  const [r, g, b] = parade(new Uint8ClampedArray([255, 0, 128, 255]), 1, 1, 1);
  assert.equal(r[255], 1);
  assert.equal(g[0], 1);
  assert.equal(b[128], 1);
});

test("histogram bins each channel and luma", () => {
  const h = histogram(split);
  assert.equal(h.r[0], 4);
  assert.equal(h.y[255], 4);
});

test("vectorscope places grey at the centre and primaries around it", () => {
  assert.deepEqual(chroma(128, 128, 128).map((v) => Math.round(v)), [0, 0]);
  const size = 129;
  assert.deepEqual(vectorPoint(128, 128, 128, size), [64, 64]);
  const red = vectorPoint(255, 0, 0, size);
  assert.ok(red[1] < 4 && red[0] < 64, "red sits up and to the left");
  const blue = vectorPoint(0, 0, 255, size);
  assert.ok(blue[0] > 124, "blue sits to the right");
  assert.equal(vectorscope(split, size)[64 * size + 64], 8);
});

test("trace brightness and level labels", () => {
  assert.equal(intensity(0, 100), 0);
  assert.ok(intensity(1, 100) > 60);
  assert.equal(intensity(1000, 100), 255);
  assert.equal(toTenBit(255), 1023);
  assert.equal(toTenBit(0), 0);
});
