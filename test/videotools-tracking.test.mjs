import test from "node:test";
import assert from "node:assert/strict";
import { trackBox, smoothResults } from "../src/engine/tracking/tracker.js";
import { clipGeometry, sourceToCanvas, canvasToSource } from "../src/engine/tracking/geometry.js";
import { followKeys, holdKeys, maskKeys, objectTimeline, simplifyKeys } from "../src/engine/tracking/keys.js";
import { valueAt } from "../src/engine/keyframes.js";

const US = 1_000_000;
const W = 240;
const H = 160;
const near = (value, wanted, tolerance) => assert.ok(Math.abs(value - wanted) <= tolerance, `${value} is not within ${tolerance} of ${wanted}`);

const hash = (x, y) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

// A textured square of side `size` centred at (cx, cy) over a dim noisy background.
function frame(cx, cy, size) {
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const u = (x + 0.5 - cx) / size;
      const v = (y + 0.5 - cy) / size;
      let value = 40 + hash(x >> 2, y >> 2) * 40;
      if (Math.abs(u) < 0.5 && Math.abs(v) < 0.5) {
        // Smooth blobs that scale with the square.
        value = 140 + 60 * Math.sin(u * 14) * Math.cos(v * 11) + 55 * Math.sin((u + 2 * v) * 9);
      }
      data[y * W + x] = Math.max(0, Math.min(255, value));
    }
  }
  return data;
}

const sequence = (positions) => ({ count: positions.length, width: W, height: H, get: (i) => frame(...positions[i]) });

test("follows a moving square in both directions", async () => {
  const path = Array.from({ length: 30 }, (_, i) => [50 + i * 4.5, 60 + 25 * Math.sin(i / 5), 32]);
  const progress = [];
  const start = 10;
  const results = await trackBox({ frames: sequence(path), start, box: { cx: path[start][0], cy: path[start][1], w: 32, h: 32 }, onProgress: (p) => progress.push(p) });
  assert.equal(results.length, 30);
  for (const r of results) {
    near(r.cx, path[r.index][0], 1.5);
    near(r.cy, path[r.index][1], 1.5);
    assert.ok(!r.lost && r.score > 0.8, `score ${r.score} at ${r.index}`);
  }
  assert.equal(progress.at(-1), 1);
});

test("follows growth with the scale search on", async () => {
  const path = Array.from({ length: 24 }, (_, i) => [80 + i * 2, 80, 30 * 1.025 ** i]);
  const results = await trackBox({ frames: sequence(path), start: 0, box: { cx: 80, cy: 80, w: 30, h: 30 }, direction: "forward" });
  const last = results.at(-1);
  near(last.cx, path[23][0], 2);
  near(last.w, path[23][2], path[23][2] * 0.12);
});

test("direction limits the frames tracked; a vanished object is marked lost", async () => {
  const path = [[60, 60, 30], [63, 60, 30], [66, 60, 30], [69, 60, 30], [-200, -200, 30], [-200, -200, 30]];
  const back = await trackBox({ frames: sequence(path), start: 2, box: { cx: 66, cy: 60, w: 30, h: 30 }, direction: "backward" });
  assert.deepEqual(back.map((r) => r.index), [0, 1, 2]);
  const all = await trackBox({ frames: sequence(path), start: 0, box: { cx: 60, cy: 60, w: 30, h: 30 }, direction: "forward" });
  assert.ok(all[3].score > 0.8);
  assert.ok(all[4].lost && all[5].lost);
  near(all[5].cx, 69, 1.5);
});

test("a flat area is refused and a job can be cancelled", async () => {
  const flat = { count: 3, width: W, height: H, get: () => new Uint8Array(W * H).fill(90) };
  await assert.rejects(trackBox({ frames: flat, box: { cx: 50, cy: 50, w: 20, h: 20 } }), /more detail/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(trackBox({ frames: sequence([[50, 50, 30], [52, 50, 30]]), box: { cx: 50, cy: 50, w: 30, h: 30 }, signal: controller.signal }), /Cancelled/);
});

test("smoothing keeps straight motion where it is", () => {
  const line = Array.from({ length: 5 }, (_, i) => ({ cx: i, cy: 0, w: 1, h: 1 }));
  assert.deepEqual(smoothResults(line, 2).map((r) => r.cx), [0, 1, 2, 3, 4]);
});

test("canvas and source coordinates invert, with crop, flip and rotation", () => {
  const segment = { transform: { x: 0.2, y: -0.1, scale: 1.5, scaleX: 1, scaleY: 1, rotation: 30, flipH: true }, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } };
  const geometry = clipGeometry({ width: 1920, height: 1080 }, segment, { width: 1280, height: 720 });
  const p = sourceToCanvas(geometry, 0.3, 0.7);
  const s = canvasToSource(geometry, p.x, p.y);
  near(s.u, 0.3, 1e-9);
  near(s.v, 0.7, 1e-9);
  // The crop centre lands on the clip centre.
  near(sourceToCanvas(geometry, 0.35, 0.5).x, 1920 / 2 + 0.2 * 960, 1e-6);
});

const canvas = { width: 1000, height: 500 };
const material = { width: 1000, height: 500 };
const clip = { start: 2 * US, duration: 2 * US, sourceStart: US, speed: 1, transform: { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0 } };
// The object crosses the frame left to right and doubles in size.
const samples = Array.from({ length: 21 }, (_, i) => ({ time: US + i * 100_000, u: 0.2 + i * 0.03, v: 0.5, w: 0.1 * (1 + i / 20), h: 0.1 * (1 + i / 20) }));

test("object positions follow the clip's speed and reverse", () => {
  const fast = objectTimeline({ ...clip, duration: US, speed: 2 }, samples, 10);
  near(fast.at(-1).u, 0.8, 1e-6);
  const back = objectTimeline({ ...clip, reverse: true }, samples, 10);
  near(back[0].u, 0.8, 1e-3);
  near(back.at(-1).u, 0.2, 1e-6);
});

test("an element keeps its offset from the object and grows with it", () => {
  const follower = { start: 2 * US, duration: 2 * US, transform: { x: -0.6, y: -0.4, scale: 1 } };
  const keys = followKeys({ canvas, follower, clip, material, samples, anchor: 2 * US, scale: true, distance: false });
  // At the start it has not moved.
  near(valueAt(keys["transform.x"], 0), -0.6, 1e-3);
  near(valueAt(keys["transform.y"], 0), -0.4, 1e-3);
  // Object moved 600 px = 1.2 half-canvases.
  near(valueAt(keys["transform.x"], 2 * US), 0.6, 1e-2);
  near(valueAt(keys["transform.scale"], 2 * US), 2, 0.05);
  const spread = followKeys({ canvas, follower, clip, material, samples, anchor: 2 * US, distance: true, scale: false });
  assert.ok(!spread["transform.scale"]);
  near(valueAt(spread["transform.y"], 2 * US), -0.8, 0.02);
});

test("camera tracking keeps the object still and covers the canvas", () => {
  const keys = holdKeys({ canvas, clip, material, samples, anchor: 2 * US, fit: false, lockSize: false });
  for (const t of [0, US, 2 * US]) {
    const geometry = clipGeometry(canvas, { ...clip, keyframes: keys }, material, t);
    const u = 0.2 + (t / US) * 0.3;
    near(sourceToCanvas(geometry, u, 0.5).x, 200, 2);
  }
  // An object near the middle: the constant zoom stays under its limit.
  const central = samples.map((p, i) => ({ ...p, u: 0.4 + i * 0.01 }));
  const fitted = holdKeys({ canvas, clip, material, samples: central, anchor: 2 * US, fit: true, centre: true, lockSize: true });
  for (let t = 0; t <= 2 * US; t += US / 4) {
    const g = clipGeometry(canvas, { ...clip, keyframes: fitted }, material, t);
    assert.ok(g.cx - g.width / 2 <= 1 && g.cx + g.width / 2 >= 999, `gap at ${t}: ${g.cx} ${g.width}`);
    assert.ok(g.cy - g.height / 2 <= 1 && g.cy + g.height / 2 >= 499);
  }
});

test("mask keys stay on the object", () => {
  const masked = { ...clip, mask: { id: "circle", center: [0.2, 0.4], size: [0.2, 0.2] } };
  const keys = maskKeys({ clip: masked, samples, anchor: 2 * US });
  const end = valueAt(keys["mask.center"], 2 * US);
  near(end[0], 0.8, 0.01);
  near(end[1], 0.3, 0.01);
  near(valueAt(keys["mask.size"], 2 * US)[0], 0.4, 0.01);
});

test("redundant keys are removed", () => {
  const line = Array.from({ length: 50 }, (_, i) => ({ t: i, v: i * 2 }));
  assert.equal(simplifyKeys(line, 0.01).length, 2);
  const bent = [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 2, v: 0 }];
  assert.equal(simplifyKeys(bent, 0.01).length, 3);
});
