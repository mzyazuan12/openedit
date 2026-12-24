import test from "node:test";
import assert from "node:assert/strict";
import { listEffects, getEffect } from "../src/engine/effects/index.js";
import { IDENTITY } from "../src/engine/effects/animation/_core.js";

const FIELDS = ["x", "y", "scale", "scaleX", "scaleY", "rotation", "opacity", "blur", "reveal"];

function distance(a, b) {
  let d = 0;
  for (const k of FIELDS) d = Math.max(d, Math.abs(a[k] - b[k]) / (k === "rotation" ? 360 : 1));
  for (const k of Object.keys(IDENTITY.clip)) d = Math.max(d, Math.abs(a.clip[k] - b.clip[k]));
  return d;
}

function assertShape(t, tag) {
  for (const k of FIELDS) assert.ok(Number.isFinite(t[k]), `${tag} ${k}=${t[k]}`);
  for (const k of Object.keys(IDENTITY.clip)) assert.ok(Number.isFinite(t.clip[k]), `${tag} clip.${k}`);
  assert.ok(t.opacity >= 0 && t.opacity <= 1, `${tag} opacity ${t.opacity}`);
  assert.ok(t.blur >= 0, `${tag} blur`);
}

const SAMPLES = Array.from({ length: 41 }, (_, i) => i / 40);

test("in animations end exactly at identity and approach it smoothly", () => {
  const ins = listEffects("animation", "in");
  assert.ok(ins.length >= 20);
  for (const a of ins) {
    assert.equal(distance(a.transform(1, { duration: 0.5 }), IDENTITY), 0, a.id);
    assert.ok(distance(a.transform(0.995, { duration: 0.5 }), IDENTITY) < 0.03, `${a.id} jumps at the end`);
    assert.ok(distance(a.transform(0, { duration: 0.5 }), IDENTITY) > 0.05, `${a.id} does nothing at the start`);
    for (const p of SAMPLES) assertShape(a.transform(p, { duration: 0.5 }), `${a.id}@${p}`);
    // Out of range progress clamps.
    assert.deepEqual(a.transform(5), a.transform(1));
    assert.deepEqual(a.transform(-1), a.transform(0));
  }
});

test("out animations start at identity and mirror their in", () => {
  const outs = listEffects("animation", "out");
  assert.ok(outs.length >= 20);
  for (const a of outs) {
    const src = getEffect("animation", a.id.replace(/^out-/, "in-"));
    assert.ok(src, `${a.id} has an in`);
    assert.equal(distance(a.transform(0), IDENTITY), 0, a.id);
    assert.ok(distance(a.transform(0.005), IDENTITY) < 0.03, `${a.id} jumps at the start`);
    for (const p of SAMPLES) {
      assert.deepEqual(a.transform(p), src.transform(1 - p), `${a.id}@${p}`);
      assertShape(a.transform(p), `${a.id}@${p}`);
    }
  }
});

test("combo animations start at identity and are periodic", () => {
  const combos = listEffects("animation", "combo");
  assert.ok(combos.length >= 10);
  for (const a of combos) {
    assert.ok(a.period > 0, a.id);
    const duration = a.period * 4;
    assert.ok(distance(a.transform(0, { duration }), IDENTITY) < 1e-12, `${a.id} not identity at 0`);
    let moved = 0;
    for (const p of SAMPLES.slice(0, 30)) {
      const t = a.transform(p * 0.75, { duration });
      const later = a.transform(p * 0.75 + a.period / duration, { duration });
      assertShape(t, `${a.id}@${p}`);
      const d = distance(t, later);
      // spin wraps by a full turn, which is the same pose
      assert.ok(d < 1e-6 || (a.id === "combo-spin" && Math.abs(Math.abs(t.rotation - later.rotation) - 360) < 1e-6), `${a.id} not periodic at ${p}: ${d}`);
      moved = Math.max(moved, distance(t, IDENTITY));
    }
    assert.ok(moved > 0.005, `${a.id} never moves`);
    // Continuous across the loop seam.
    const eps = 1e-4;
    const before = a.transform((a.period - eps) / duration, { duration });
    const after = a.transform((a.period + eps) / duration, { duration });
    const seam = distance(before, after);
    assert.ok(seam < 0.02 || a.id === "combo-spin" || a.id === "combo-jitter", `${a.id} seam ${seam}`);
  }
});

test("combo amount scales the motion and period can be overridden", () => {
  const pulse = getEffect("animation", "combo-pulse");
  const full = pulse.transform(0.25, { duration: 1.6 });
  const half = pulse.transform(0.25, { duration: 1.6, amount: 0.5 });
  assert.ok(Math.abs(half.scale - 1 - (full.scale - 1) / 2) < 1e-12);
  const slow = pulse.transform(0.25, { duration: 1.6, period: 3.2 });
  assert.notEqual(slow.scale, full.scale);
});

test("typewriter is a text animation that reveals characters", () => {
  const tw = getEffect("animation", "in-typewriter");
  assert.equal(tw.text, true);
  assert.equal(tw.transform(0).reveal, 0);
  assert.equal(tw.transform(0.5).reveal, 0.5);
  assert.equal(getEffect("animation", "out-typewriter").text, true);
});

test("required presets exist", () => {
  for (const id of ["fade", "zoom-in", "zoom-out", "slide-left", "slide-right", "slide-up", "slide-down", "rotate", "spin", "bounce", "pop", "wipe-left", "blur", "flip", "swing", "drop", "rise", "shake", "typewriter"]) {
    assert.ok(getEffect("animation", `in-${id}`), `in-${id}`);
    assert.ok(getEffect("animation", `out-${id}`), `out-${id}`);
  }
  for (const id of ["shake", "swing", "pulse", "float", "wobble", "spin", "flicker", "jelly"]) assert.ok(getEffect("animation", `combo-${id}`), id);
});
