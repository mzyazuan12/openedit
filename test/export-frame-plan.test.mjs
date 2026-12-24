import test from "node:test";
import assert from "node:assert/strict";
import { US } from "../src/engine/project.js";
import { canDecode, decodePath, decodeRate, decodeSize, frameCount, frameIndex, maxZoom, outputTime, reusable } from "../src/engine/export/frame-plan.js";
import { packedSize } from "../src/engine/export/frame-output.js";

test("output frame times do not drift at fractional rates", () => {
  assert.equal(outputTime(0, 0, 29.97), 0);
  assert.equal(outputTime(2 * US, 30, 30), 3 * US);
  // Each time is computed from the index, not by adding a rounded step.
  assert.equal(outputTime(0, 2997, 29.97), 100 * US);
  assert.equal(outputTime(0, 5994, 59.94), 100 * US);
});

test("frame count covers the range and is never zero", () => {
  assert.equal(frameCount({ start: 0, end: 5 * US }, 30), 150);
  assert.equal(frameCount({ start: 1 * US, end: 2 * US }, 29.97), 30);
  assert.equal(frameCount({ start: 0, end: 1 }, 30), 1);
});

test("decode rate follows speed, so one sample serves one output frame", () => {
  assert.equal(decodeRate({}, { fps: 24 }, 30), 30);
  assert.equal(decodeRate({ speed: 2 }, { fps: 30 }, 30), 15);
  assert.equal(decodeRate({ speed: 0.5 }, { fps: 30 }, 30), 60);
  assert.equal(decodeRate({ freeze: true, speed: 4 }, { fps: 30 }, 25), 25);
  const curve = { speed: 1, speedCurve: [{ t: 0, v: 1 }, { t: 1, v: 3 }] };
  assert.equal(decodeRate(curve, { fps: 24 }, 60), 24);
  assert.equal(decodeRate(curve, { fps: 240 }, 60), 120);
  assert.equal(decodeRate(curve, {}, 60), 30);
});

test("frame index picks the sample on screen at a source time", () => {
  assert.equal(frameIndex(0, 0, 30), 0);
  // Rounded microsecond times must not fall back to the previous frame.
  for (let i = 0; i < 2000; i += 1) assert.equal(frameIndex(Math.round((i * US) / 30), 0, 30), i);
  for (let i = 0; i < 2000; i += 1) assert.equal(frameIndex(Math.round((i * US) / 29.97), 0, 29.97), i);
  assert.equal(frameIndex(2 * US + 20_000, 2 * US, 30), 0);
  assert.equal(frameIndex(1 * US, 2 * US, 30), 0);
});

test("decode size never exceeds the source and follows zoom and crop", () => {
  const material = { width: 3840, height: 2160 };
  assert.deepEqual(decodeSize(material, {}, 1920, 1080), [1920, 1080]);
  assert.deepEqual(decodeSize(material, { transform: { scale: 2 } }, 1920, 1080), [3840, 2160]);
  assert.deepEqual(decodeSize(material, { transform: { scale: 0.5 } }, 1920, 1080), [1920, 1080]);
  assert.deepEqual(decodeSize(material, { crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }, 1920, 1080), [3840, 2160]);
  assert.deepEqual(decodeSize({ width: 640, height: 360 }, {}, 3840, 2160), [640, 360]);
  const keyed = { transform: { scale: 1 }, keyframes: { "transform.scale": [{ t: 0, v: 1 }, { t: US, v: 1.5 }] } };
  assert.equal(maxZoom(keyed), 1.5);
  assert.deepEqual(decodeSize(material, keyed, 1280, 720), [1920, 1080]);
  assert.equal(maxZoom({ animations: { in: { id: "zoom" } } }), 2);
});

test("a decoder is reused only when reading forwards is cheaper than seeking", () => {
  const session = { path: "/a.mp4", width: 1920, height: 1080, rate: 30, start: 1 * US, index: 30 };
  const want = { path: "/a.mp4", width: 1920, height: 1080, rate: 30, sourceTime: 2 * US };
  assert.equal(reusable(session, want), true);
  assert.equal(reusable(session, { ...want, sourceTime: 1.5 * US }), false, "backwards");
  assert.equal(reusable(session, { ...want, sourceTime: 0 }), false, "before its start");
  assert.equal(reusable(session, { ...want, sourceTime: 4 * US }), true);
  assert.equal(reusable(session, { ...want, sourceTime: 4.5 * US }), false, "long gap");
  assert.equal(reusable(session, { ...want, path: "/b.mp4" }), false);
  assert.equal(reusable(session, { ...want, rate: 15 }), false);
  assert.equal(reusable(null, want), false);
});

test("which layers are decoded, and from which file", () => {
  const layer = { material: { kind: "video", path: "/a.mov" }, segment: {} };
  assert.equal(canDecode(layer), true);
  assert.equal(canDecode({ ...layer, segment: { reverse: true } }), false);
  assert.equal(canDecode({ ...layer, material: { kind: "image", path: "/a.png" } }), false);
  assert.equal(canDecode({ ...layer, material: { kind: "video", url: "blob:x", path: "/a" } }), false);
  assert.equal(decodePath({ path: "/a.mov", proxyPath: "/p.mp4" }), "/p.mp4");
  assert.equal(decodePath({ path: "/a.mov", proxyPath: "/p.mp4", needsProxy: true }), "/a.mov");
});

test("the packed I420 target holds every byte of the three planes", () => {
  for (const [w, h] of [[1920, 1080], [1080, 1920], [854, 480], [642, 362], [3840, 2160], [16, 16]]) {
    const p = packedSize(w, h);
    assert.equal(p.bytes, (w * h * 3) / 2);
    assert.ok(p.width * p.height * 4 >= p.bytes);
    assert.ok((p.width * (p.height - 1)) * 4 < p.bytes, "no spare rows");
  }
});
