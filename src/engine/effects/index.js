// Openedit effect registry.
//
// Every effect is a plain object (see docs/ARCHITECTURE.md, "Effect contract"):
//   { id, name, category, group, params, glsl?, transform?, uniforms?, preview? }
//
// Categories and what their GLSL body must define:
//   adjust, filter, video, key, body   vec4 apply(vec2 uv)      input  u_src
//   transition                         vec4 apply(vec2 uv)      inputs u_from, u_to, u_progress
//   mask                               float maskAt(vec2 uv)    inputs u_center, u_size, u_rotation, u_feather, u_invert
//   blend                              vec3 blend(vec3 base, vec3 top)   inputs u_base, u_top (main is generated)
//   animation                          no shader: transform(progress, { duration }) -> deltas
//
// Public API
//   CATEGORIES                         category metadata (inputs, what the body defines)
//   listEffects(category, kind?)       effects of a category (animation: optional kind "in" | "out" | "combo")
//   getEffect(category, id)            one effect or undefined
//   allEffects()                       every effect of every category
//   buildFragmentShader(effect, opts)  full GLSL ES 3.00 fragment shader source
//   uniformList(effect)                [{ name, type }] of every uniform the shader declares
//   defaultParams(effect)              { [key]: default UI value }
//   uniformValues(effect, params)      { u_<key>: number | [r, g, b] } in shader units
//   parseColor(value)                  "#rrggbb" | "#rgb" | [r, g, b] (0..1) -> [r, g, b]
//   parseLut (.cube / .3dl), parseCubeLut, parse3dlLut, lutToStrip
//                                      re-exported from ./filter/lut.js

import { GLSL_COMMON, GLSL_SOURCE, GLSL_TRANSITION, GLSL_MASK } from "./glsl-lib.js";
import adjustAll from "./adjust/_all.js";
import filterAll from "./filter/_all.js";
import videoAll from "./video/_all.js";
import transitionAll from "./transition/_all.js";
import maskAll from "./mask/_all.js";
import blendAll from "./blend/_all.js";
import keyAll from "./key/_all.js";
import animationAll from "./animation/_all.js";
import colorAll from "./color/_all.js";
import retouchAll from "./retouch/_all.js";
import motionAll from "./motion/_all.js";

export { parseCubeLut, parse3dlLut, parseLut, lutToStrip, identityLut } from "./filter/lut.js";

const SRC_INPUTS = [{ name: "u_src", type: "sampler2D" }];

export const CATEGORIES = {
  adjust: { label: "Adjust", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  filter: { label: "Filters", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  video: { label: "Effects", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  key: { label: "Keying", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  // Internal passes of the colour, retouch and motion-blur tools.
  color: { label: "Color", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  retouch: { label: "Retouch", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  motion: { label: "Motion blur", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  body: { label: "Body effects", body: "vec4 apply(vec2 uv)", inputs: SRC_INPUTS },
  transition: {
    label: "Transitions",
    body: "vec4 apply(vec2 uv)",
    inputs: [
      { name: "u_from", type: "sampler2D" },
      { name: "u_to", type: "sampler2D" },
    ],
  },
  mask: {
    label: "Masks",
    body: "float maskAt(vec2 uv)",
    inputs: [
      { name: "u_center", type: "vec2" }, // uv units, default (0.5, 0.5)
      { name: "u_size", type: "vec2" }, // full width/height as fractions of the frame, default (0.5, 0.5)
      { name: "u_rotation", type: "float" }, // degrees, counter-clockwise
      { name: "u_feather", type: "float" }, // soft edge width in frame heights (param "feather")
      { name: "u_invert", type: "float" }, // 0 / 1 (param "invert")
    ],
  },
  blend: {
    label: "Blend modes",
    body: "vec3 blend(vec3 base, vec3 top)",
    inputs: [
      { name: "u_base", type: "sampler2D" },
      { name: "u_top", type: "sampler2D" },
    ],
  },
  animation: { label: "Animations", body: null, inputs: [] },
};

const STANDARD_UNIFORMS = [
  { name: "u_resolution", type: "vec2" },
  { name: "u_time", type: "float" },
  { name: "u_duration", type: "float" },
  { name: "u_progress", type: "float" },
  { name: "u_intensity", type: "float" },
];

const REGISTRY = {
  adjust: adjustAll,
  filter: filterAll,
  video: videoAll,
  transition: transitionAll,
  mask: maskAll,
  blend: blendAll,
  key: keyAll,
  color: colorAll,
  retouch: retouchAll,
  motion: motionAll,
  body: [],
  animation: animationAll,
};

const BY_ID = {};
for (const [category, list] of Object.entries(REGISTRY)) {
  BY_ID[category] = new Map();
  for (const effect of list) {
    if (effect.category !== category) throw new Error(`effect ${effect.id} is listed under ${category} but says ${effect.category}`);
    if (BY_ID[category].has(effect.id)) throw new Error(`duplicate ${category} effect id ${effect.id}`);
    BY_ID[category].set(effect.id, effect);
  }
}

export function listEffects(category, kind) {
  const list = REGISTRY[category] || [];
  return kind ? list.filter((e) => e.kind === kind) : list.slice();
}

export function getEffect(category, id) {
  return BY_ID[category]?.get(id);
}

export function allEffects() {
  return Object.values(REGISTRY).flat();
}

export function paramUniformName(key) {
  return `u_${key}`;
}

// Params of type "file" (or with uniform: false) are UI-only: the compositor
// handles them itself (e.g. the LUT file of filter/lut).
function hasUniform(param) {
  return param.uniform !== false && param.type !== "file";
}

function paramGlslType(param) {
  return param.type === "color" ? "vec3" : "float";
}

// Every uniform the generated shader declares, in declaration order.
export function uniformList(effect) {
  const cat = CATEGORIES[effect.category];
  if (!cat || !cat.body) return [];
  const out = [];
  const seen = new Set();
  const add = (u) => {
    if (seen.has(u.name)) return;
    seen.add(u.name);
    out.push(u);
  };
  STANDARD_UNIFORMS.forEach(add);
  cat.inputs.forEach(add);
  (effect.uniforms || []).forEach(add);
  for (const p of effect.params || []) if (hasUniform(p)) add({ name: paramUniformName(p.key), type: paramGlslType(p) });
  return out;
}

const MAINS = {
  source: `
void main() {
  outColor = apply(v_uv);
}
`,
  transitionGuarded: `
void main() {
  if (u_progress <= 0.0) outColor = texture(u_from, v_uv);
  else if (u_progress >= 1.0) outColor = texture(u_to, v_uv);
  else outColor = apply(v_uv);
}
`,
  transitionRaw: `
void main() {
  outColor = apply(v_uv);
}
`,
  mask: `
void main() {
  float m = clamp(maskAt(v_uv), 0.0, 1.0);
  if (u_invert > 0.5) m = 1.0 - m;
  outColor = vec4(m);
}
`,
  // Straight-alpha "source over" with the blend function applied where both
  // layers exist (W3C compositing model). u_intensity scales the top opacity.
  blend: `
void main() {
  vec4 b = texture(u_base, v_uv);
  vec4 t = texture(u_top, v_uv);
  float ta = clamp(t.a * u_intensity, 0.0, 1.0);
  vec3 mixed = clamp(blend(clamp(b.rgb, 0.0, 1.0), clamp(t.rgb, 0.0, 1.0)), 0.0, 1.0);
  vec3 src = mix(t.rgb, mixed, b.a);
  float a = ta + b.a * (1.0 - ta);
  vec3 premul = src * ta + b.rgb * b.a * (1.0 - ta);
  outColor = vec4(a > 0.0 ? premul / a : vec3(0.0), a);
}
`,
};

// options.endpointGuard (transitions, default true): return u_from exactly at
// progress <= 0 and u_to exactly at progress >= 1. The bodies already meet
// this on their own (the GPU check builds them with the guard off).
export function buildFragmentShader(effect, options = {}) {
  const category = effect.category;
  const cat = CATEGORIES[category];
  if (!cat || !cat.body) throw new Error(`category ${category} has no shader`);
  if (typeof effect.glsl !== "string") throw new Error(`effect ${effect.id} has no glsl`);
  const decls = uniformList(effect)
    .map((u) => `uniform ${u.type} ${u.name};`)
    .join("\n");
  let helpers = GLSL_COMMON;
  if (cat.inputs.some((u) => u.name === "u_src")) helpers += GLSL_SOURCE;
  if (category === "transition") helpers += GLSL_TRANSITION;
  if (category === "mask") helpers += GLSL_MASK;
  let main;
  if (category === "transition") main = options.endpointGuard === false ? MAINS.transitionRaw : MAINS.transitionGuarded;
  else if (category === "mask") main = MAINS.mask;
  else if (category === "blend") main = MAINS.blend;
  else main = MAINS.source;
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_uv;
out vec4 outColor;
${decls}
${helpers}
// ---- effect: ${category}/${effect.id} ----
${effect.glsl}
// ---- main ----
${main}`;
}

export function defaultParams(effect) {
  const out = {};
  for (const p of effect.params || []) out[p.key] = Array.isArray(p.default) ? p.default.slice() : p.default;
  return out;
}

export function parseColor(value) {
  if (Array.isArray(value)) return [0, 1, 2].map((i) => clamp01(Number(value[i]) || 0));
  if (typeof value === "string") {
    let hex = value.trim().replace(/^#/, "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
      return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    }
  }
  return [0, 0, 0];
}

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

function selectIndex(param, value) {
  const options = param.options || [];
  if (typeof value === "number") return Math.max(0, Math.min(options.length - 1, Math.round(value)));
  const i = options.findIndex((o) => (typeof o === "object" ? o.value === value || o.label === value : o === value));
  return i < 0 ? 0 : i;
}

// Param values (UI units) -> uniform values (shader units).
//   range:  clamp(value, min, max) * (scale ?? 1)
//   bool:   0 / 1
//   select: option index (value may be the option value, its label or an index)
//   color:  [r, g, b] in 0..1
// A param keyed "intensity" maps onto the standard u_intensity uniform.
export function uniformValues(effect, params = {}) {
  const out = {};
  for (const p of effect.params || []) {
    if (!hasUniform(p)) continue;
    const raw = params[p.key] !== undefined ? params[p.key] : p.default;
    const name = paramUniformName(p.key);
    if (p.type === "color") out[name] = parseColor(raw);
    else if (p.type === "bool") out[name] = raw ? 1 : 0;
    else if (p.type === "select") out[name] = selectIndex(p, raw);
    else {
      let v = Number(raw);
      if (!Number.isFinite(v)) v = Number(p.default) || 0;
      if (p.min !== undefined) v = Math.max(p.min, v);
      if (p.max !== undefined) v = Math.min(p.max, v);
      out[name] = v * (p.scale ?? 1);
    }
  }
  return out;
}
