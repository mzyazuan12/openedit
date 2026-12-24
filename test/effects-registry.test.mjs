import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATEGORIES,
  listEffects,
  getEffect,
  allEffects,
  buildFragmentShader,
  uniformList,
  defaultParams,
  uniformValues,
  parseColor,
} from "../src/engine/effects/index.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/engine/effects");

const MIN = { adjust: 1, filter: 41, video: 40, transition: 40, mask: 7, blend: 23, key: 1 };

test("every category meets its minimum count", () => {
  for (const [cat, n] of Object.entries(MIN)) assert.ok(listEffects(cat).length >= n, `${cat}: ${listEffects(cat).length} < ${n}`);
  assert.ok(listEffects("animation", "in").length >= 20);
  assert.ok(listEffects("animation", "out").length >= 20);
  assert.ok(listEffects("animation", "combo").length >= 10);
  assert.deepEqual(listEffects("nope"), []);
});

test("each category list (_all.js) names exactly the modules in its folder", () => {
  for (const cat of ["adjust", "filter", "video", "transition", "mask", "blend", "key", "animation"]) {
    const files = fs
      .readdirSync(path.join(ROOT, cat))
      .filter((f) => f.endsWith(".js") && !f.startsWith("_"))
      .map((f) => f.slice(0, -3))
      .sort();
    const ids = listEffects(cat)
      .map((e) => e.id)
      .sort();
    assert.deepEqual(ids, files, cat);
  }
});

test("required blend modes and named effects exist", () => {
  const blends = "normal darken multiply color-burn linear-burn lighten screen color-dodge add overlay soft-light hard-light vivid-light linear-light pin-light difference exclusion subtract divide hue saturation color luminosity".split(" ");
  for (const id of blends) assert.ok(getEffect("blend", id), id);
  for (const id of "linear mirror circle rectangle heart star filmstrip".split(" ")) assert.ok(getEffect("mask", id), id);
  assert.ok(getEffect("key", "chroma"));
  assert.ok(getEffect("filter", "lut"));
  assert.ok(getEffect("adjust", "adjust"));
  assert.equal(getEffect("video", "missing"), undefined);
});

test("effect metadata and params are well formed", () => {
  for (const e of allEffects()) {
    const tag = `${e.category}/${e.id}`;
    assert.match(e.id, /^[a-z0-9-]+$/, tag);
    assert.ok(typeof e.name === "string" && e.name.length > 0 && e.name.length <= 24, `${tag} name`);
    assert.ok(typeof e.group === "string" && e.group.length > 0, `${tag} group`);
    assert.ok(CATEGORIES[e.category], tag);
    const keys = new Set();
    for (const p of e.params) {
      assert.match(p.key, /^[a-zA-Z][a-zA-Z0-9]*$/, `${tag} key ${p.key}`);
      assert.ok(!keys.has(p.key), `${tag} duplicate ${p.key}`);
      keys.add(p.key);
      assert.ok(["range", "color", "bool", "select", "file"].includes(p.type), `${tag} ${p.key} type`);
      if (p.type === "range") {
        assert.ok(p.min < p.max && p.default >= p.min && p.default <= p.max, `${tag} ${p.key} range`);
      }
      if (p.type === "select") assert.ok(p.options.length >= 2 && p.options.includes(p.default), `${tag} ${p.key} options`);
      if (p.type === "color") assert.match(p.default, /^#[0-9a-f]{6}$/i, `${tag} ${p.key} color`);
    }
    if (e.category === "animation") {
      assert.equal(typeof e.transform, "function", tag);
      continue;
    }
    assert.equal(typeof e.glsl, "string", tag);
    const fn = { mask: /float\s+maskAt\s*\(\s*vec2\s+\w+\s*\)/, blend: /vec3\s+blend\s*\(\s*vec3\s+\w+\s*,\s*vec3\s+\w+\s*\)/ }[e.category] || /vec4\s+apply\s*\(\s*vec2\s+\w+\s*\)/;
    assert.match(e.glsl, fn, `${tag} entry point`);
    assert.doesNotMatch(e.glsl, /texture2D|#extension|gl_FragColor/, `${tag} portable GLSL`);
  }
});

test("buildFragmentShader produces a complete GLSL ES 3.00 shader", () => {
  for (const e of allEffects()) {
    if (e.category === "animation") {
      assert.throws(() => buildFragmentShader(e));
      continue;
    }
    const src = buildFragmentShader(e);
    assert.ok(src.startsWith("#version 300 es\n"), e.id);
    assert.match(src, /precision highp float;/);
    assert.match(src, /in vec2 v_uv;/);
    assert.match(src, /out vec4 outColor;/);
    assert.match(src, /void main\(\)/);
    for (const u of ["u_resolution", "u_time", "u_duration", "u_progress", "u_intensity"]) assert.match(src, new RegExp(`uniform \\w+ ${u};`));
    // No uniform is declared twice.
    const decl = [...src.matchAll(/^uniform \w+ (\w+);$/gm)].map((m) => m[1]);
    assert.equal(new Set(decl).size, decl.length, `${e.category}/${e.id} duplicate uniform`);
    assert.deepEqual(decl, uniformList(e).map((u) => u.name));
    for (const p of e.params) if (p.type !== "file") assert.ok(decl.includes(`u_${p.key}`), `${e.id} u_${p.key}`);
  }
  const tr = getEffect("transition", "mix");
  assert.match(buildFragmentShader(tr), /u_progress <= 0\.0\) outColor = texture\(u_from/);
  assert.doesNotMatch(buildFragmentShader(tr, { endpointGuard: false }), /u_progress <= 0\.0/);
  assert.match(buildFragmentShader(getEffect("transition", "mix")), /uniform sampler2D u_from;\nuniform sampler2D u_to;/);
  assert.match(buildFragmentShader(getEffect("blend", "multiply")), /uniform sampler2D u_base;[\s\S]*uniform sampler2D u_top;/);
  assert.match(buildFragmentShader(getEffect("mask", "circle")), /uniform vec2 u_center;[\s\S]*uniform float u_invert;/);
  assert.match(buildFragmentShader(getEffect("filter", "lut")), /uniform sampler2D u_lut;\nuniform float u_lutSize;\nuniform float u_lutCols;/);
  assert.match(buildFragmentShader(getEffect("video", "duotone")), /uniform vec3 u_dark;/);
});

test("defaultParams returns every param default", () => {
  const e = getEffect("video", "dither");
  assert.deepEqual(defaultParams(e), { intensity: 100, levels: 2, pixel: 2, dark: "#1d2b2a", light: "#d9e8c4" });
  const adj = getEffect("adjust", "adjust");
  const d = defaultParams(adj);
  assert.equal(Object.keys(d).length, 17);
  assert.ok(Object.values(d).every((v) => v === 0));
});

test("uniformValues maps UI units to shader units", () => {
  const adj = getEffect("adjust", "adjust");
  const u = uniformValues(adj, { brightness: 50, contrast: -100, sharpen: 250, hue: "x" });
  assert.equal(u.u_brightness, 0.5);
  assert.equal(u.u_contrast, -1);
  assert.equal(u.u_sharpen, 1, "clamped to max then scaled");
  assert.equal(u.u_hue, 0, "non-numeric falls back to default");
  assert.equal(u.u_saturation, 0);
  for (const p of adj.params) assert.ok(`u_${p.key}` in u);

  const strobe = getEffect("video", "strobe");
  assert.equal(uniformValues(strobe, { mode: "White" }).u_mode, 1);
  assert.equal(uniformValues(strobe, { mode: 2 }).u_mode, 2);
  assert.equal(uniformValues(strobe, { mode: 9 }).u_mode, 2);
  assert.equal(uniformValues(strobe, {}).u_mode, 0);
  assert.equal(uniformValues(strobe, { intensity: 30 }).u_intensity, 0.3, "intensity param feeds u_intensity");

  const mask = getEffect("mask", "rectangle");
  const m = uniformValues(mask, { invert: true, feather: 100, radius: 50 });
  assert.deepEqual(m, { u_radius: 0.5, u_feather: 0.5, u_invert: 1 });

  const key = getEffect("key", "chroma");
  assert.deepEqual(uniformValues(key, { color: "#ff0000" }).u_color, [1, 0, 0]);

  const lut = getEffect("filter", "lut");
  assert.deepEqual(Object.keys(uniformValues(lut, { lutFile: "/x.cube" })), ["u_intensity"], "file params have no uniform");
});

test("parseColor accepts hex and arrays", () => {
  assert.deepEqual(parseColor("#fff"), [1, 1, 1]);
  assert.deepEqual(parseColor("#000000"), [0, 0, 0]);
  assert.deepEqual(parseColor("336699").map((x) => Math.round(x * 255)), [0x33, 0x66, 0x99]);
  assert.deepEqual(parseColor([0.5, 2, -1]), [0.5, 1, 0]);
  assert.deepEqual(parseColor("nope"), [0, 0, 0]);
});

test("filters expose intensity 0..100 that maps onto u_intensity", () => {
  for (const f of listEffects("filter")) {
    const p = f.params.find((x) => x.key === "intensity");
    assert.ok(p, f.id);
    assert.equal(p.min, 0);
    assert.equal(p.max, 100);
    assert.equal(uniformValues(f, { intensity: 0 }).u_intensity, 0);
    assert.equal(uniformValues(f, { intensity: 100 }).u_intensity, 1);
  }
  const groups = new Set(listEffects("filter").map((f) => f.group));
  for (const g of ["Portrait", "Life", "Food", "Scenery", "Film", "Retro", "Black & White", "Cinematic", "Vivid", "Moody", "Night", "Mono Tint"]) assert.ok(groups.has(g), g);
});
