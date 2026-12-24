// Draws one resolved frame (see resolve.js) with WebGL2.
//
// Per media layer: source → crop → chroma key → motion blur → retouch → colour
// pipeline (effects/color/_plan.js) → filter → clip effects → mask → placed on
// the canvas with its transform → blended onto the composite with its blend
// mode and opacity. Effect/filter/adjust tracks then process the composite
// below them. A transition renders both clips on
// the canvas background and mixes them with the transition shader.

import { GL, HEADER, rgb } from "./gl.js";
import { resolveFrame } from "./resolve.js";
import { colorPlan } from "./effects/color/_plan.js";
import { drawMatte, hasMatte } from "./effects/mask/_matte.js";
import { drawPattern } from "./effects/_patterns.js";

const PLACE_FS = `${HEADER}
uniform sampler2D u_src;
uniform vec2 u_canvas;    // target size in pixels
uniform vec2 u_size;      // displayed clip size in pixels
uniform vec2 u_center;    // clip centre in pixels, y down
uniform float u_rot;      // radians, clockwise on screen
uniform vec2 u_flip;      // 1 or -1
uniform vec4 u_crop;      // x, y, w, h of the source, y down, 0..1
uniform float u_opacity;
uniform float u_reveal;   // 0..1, shows the clip from left to right
uniform vec4 u_clip;      // insets: left, right, top, bottom (fractions of the clip)
void main() {
  vec2 p = vec2(v_uv.x, 1.0 - v_uv.y) * u_canvas;
  vec2 d = p - u_center;
  float c = cos(-u_rot), s = sin(-u_rot);
  d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  vec2 local = d / u_size * u_flip + 0.5;
  // Anti-aliased edges: coverage falls off over one pixel.
  vec2 edge = min(local, 1.0 - local) * u_size;
  float cover = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  if (cover <= 0.0 || local.x > u_reveal || local.x < u_clip.x || local.x > 1.0 - u_clip.y || local.y < u_clip.z || local.y > 1.0 - u_clip.w) { outColor = vec4(0.0); return; }
  vec2 src = vec2(u_crop.x + local.x * u_crop.z, 1.0 - (u_crop.y + local.y * u_crop.w));
  vec4 color = texture(u_src, src);
  outColor = vec4(color.rgb, color.a * cover * u_opacity);
}`;

// Straight-alpha "over" with a separable blend function.
function compositeSource(blendBody) {
  return `${HEADER}
uniform sampler2D u_base;
uniform sampler2D u_top;
uniform float u_opacity;
${blendBody || "vec3 blend(vec3 base, vec3 top) { return top; }"}
void main() {
  vec4 b = texture(u_base, v_uv);
  vec4 t = texture(u_top, v_uv);
  float ta = t.a * u_opacity;
  float a = ta + b.a * (1.0 - ta);
  if (a <= 0.0) { outColor = vec4(0.0); return; }
  vec3 mixed = blend(clamp(b.rgb, 0.0, 1.0), clamp(t.rgb, 0.0, 1.0));
  vec3 c = (mixed * ta * b.a + t.rgb * ta * (1.0 - b.a) + b.rgb * b.a * (1.0 - ta)) / a;
  outColor = vec4(c, a);
}`;
}

const COPY_FS = `${HEADER}
uniform sampler2D u_src;
uniform vec3 u_matte;
void main() {
  vec4 c = texture(u_src, v_uv);
  outColor = vec4(mix(u_matte, c.rgb, c.a), 1.0);
}`;

const FILL_FS = `${HEADER}
uniform vec4 u_color;
void main() { outColor = u_color; }`;

const BLUR_FS = `${HEADER}
uniform sampler2D u_src;
uniform vec2 u_dir;      // texel step
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -12; i <= 12; i++) {
    float w = exp(-float(i * i) / 72.0);
    sum += texture(u_src, v_uv + u_dir * float(i)) * w;
    total += w;
  }
  outColor = sum / total;
}`;

const MULTIPLY_ALPHA_FS = `${HEADER}
uniform sampler2D u_src;
uniform sampler2D u_mask;
void main() {
  vec4 c = texture(u_src, v_uv);
  outColor = vec4(c.rgb, c.a * texture(u_mask, v_uv).r);
}`;

const CROP_FS = `${HEADER}
uniform sampler2D u_src;
uniform vec4 u_crop;
void main() {
  vec2 local = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 src = vec2(u_crop.x + local.x * u_crop.z, 1.0 - (u_crop.y + local.y * u_crop.w));
  outColor = texture(u_src, src);
}`;

const DUPLICATE_FS = `${HEADER}
uniform sampler2D u_src;
void main() { outColor = texture(u_src, v_uv); }`;

// Shows `u_top` only where the mask covers, `u_base` elsewhere.
const MASK_MIX_FS = `${HEADER}
uniform sampler2D u_base;
uniform sampler2D u_top;
uniform sampler2D u_mask;
void main() {
  vec4 b = texture(u_base, v_uv);
  vec4 t = texture(u_top, v_uv);
  outColor = vec4(mix(b.rgb, t.rgb, texture(u_mask, v_uv).r), b.a);
}`;

// Chroma key edge feather: a separable box blur of alpha that also keeps the
// local minimum and maximum, then re-steepens the blurred edge.
const FEATHER_H_FS = `${HEADER}
uniform sampler2D u_src;
uniform vec2 u_step;
uniform int u_radius;
void main() {
  float sum = 0.0, lo = 1.0, hi = 0.0;
  for (int i = -u_radius; i <= u_radius; i++) {
    float a = texture(u_src, v_uv + u_step * float(i)).a;
    sum += a; lo = min(lo, a); hi = max(hi, a);
  }
  outColor = vec4(sum / float(2 * u_radius + 1), lo, hi, 1.0);
}`;

const FEATHER_V_FS = `${HEADER}
uniform sampler2D u_src;
uniform sampler2D u_pass;
uniform vec2 u_step;
uniform int u_radius;
uniform float u_edge;
void main() {
  float sum = 0.0, lo = 1.0, hi = 0.0;
  for (int i = -u_radius; i <= u_radius; i++) {
    vec4 s = texture(u_pass, v_uv + u_step * float(i));
    sum += s.r; lo = min(lo, s.g); hi = max(hi, s.b);
  }
  float blur = sum / float(2 * u_radius + 1);
  float t = 0.5 + u_edge / 3.0;
  float a = clamp((blur - t) * (float(u_radius) / 5.0 + 1.0) + t, lo, hi);
  a = mix(min(a, blur), blur, clamp(7.0 * u_edge, 0.0, 1.0));
  vec4 c = texture(u_src, v_uv);
  outColor = vec4(c.rgb, a);
}`;

// Running average of straight-alpha layers, done on premultiplied colour.
const AVERAGE_FS = `${HEADER}
uniform sampler2D u_base;
uniform sampler2D u_top;
uniform float u_weight;
void main() {
  vec4 a = texture(u_base, v_uv);
  vec4 b = texture(u_top, v_uv);
  vec4 m = mix(vec4(a.rgb * a.a, a.a), vec4(b.rgb * b.a, b.a), u_weight);
  outColor = vec4(m.a > 0.0 ? m.rgb / m.a : vec3(0.0), m.a);
}`;

const nonZero = (v) => Math.abs(Number(v) || 0) > 1e-6;

function hasRetouch(r) {
  return Boolean(r) && !r.off && ["smooth", "whiten", "sharpen", "tone"].some((k) => nonZero(r[k]));
}

export class Compositor {
  // registry: the module from effects/index.js ({ getEffect, buildFragmentShader, uniformValues, defaultParams })
  // textSource(layer, scale): returns { canvas, width, height } (pixels at the given scale) for text and stickers
  constructor(canvas, { registry = null, textSource = null, preserveDrawingBuffer = false } = {}) {
    this.gl = new GL(canvas, { preserveDrawingBuffer });
    this.registry = registry;
    this.textSource = textSource;
    this.sourceTextures = new Map();
    this.dataTextures = new Map(); // curve / HSL lookup textures, newest last
    this.mattes = new Map();       // canvas-drawn mask mattes per segment
    this.history = new Map();      // previous video frames for motion blur
    this.failed = new Set();
    this.width = canvas.width;
    this.height = canvas.height;
  }

  setRegistry(registry) {
    this.registry = registry;
  }

  resize(width, height) {
    this.width = Math.max(2, Math.round(width));
    this.height = Math.max(2, Math.round(height));
    this.gl.canvas.width = this.width;
    this.gl.canvas.height = this.height;
  }

  // Texture holding the current frame of a video/image element, or a canvas.
  sourceTexture(key, element) {
    let tex = this.sourceTextures.get(key);
    if (!tex) {
      tex = this.gl.texture();
      this.sourceTextures.set(key, tex);
    }
    try {
      this.gl.upload(tex, element);
    } catch {
      // A video with no decoded frame yet: keep the previous frame.
    }
    return tex;
  }

  // The picture of a media layer. While the preview's video is still seeking,
  // the last frame of the same clip stays up instead of a black flash.
  mediaTexture(layer, sources) {
    const element = sources.elementFor(layer);
    if (element) {
      const tex = this.sourceTexture(layer.segment.id, element);
      tex.materialId = layer.material.id;
      return tex;
    }
    const held = sources.holdFrames && this.sourceTextures.get(layer.segment.id);
    return held && held.width > 1 && held.materialId === layer.material.id ? held : null;
  }

  forgetSource(key) {
    const past = this.history.get(key);
    if (past) {
      this.gl.release(past.current);
      this.gl.release(past.previous);
      this.history.delete(key);
    }
    const tex = this.sourceTextures.get(key);
    if (tex) {
      this.gl.gl.deleteTexture(tex.texture);
      this.sourceTextures.delete(key);
    }
  }

  effectProgram(category, id) {
    const key = `fx:${category}:${id}`;
    if (this.failed.has(key) || !this.registry) return null;
    const effect = this.registry.getEffect(category, id);
    if (!effect) return null;
    try {
      return { effect, entry: this.gl.program(key, this.registry.buildFragmentShader(effect)) };
    } catch (error) {
      this.failed.add(key);
      console.error(error);
      return null;
    }
  }

  effectUniforms(effect, params = {}, extra = {}) {
    const merged = { ...(this.registry.defaultParams ? this.registry.defaultParams(effect) : {}), ...params };
    const values = this.registry.uniformValues ? this.registry.uniformValues(effect, merged) : {};
    const out = {};
    for (const [name, value] of Object.entries(values)) out[name.startsWith("u_") ? name : `u_${name}`] = value;
    if (out.u_intensity == null) out.u_intensity = merged.intensity != null ? merged.intensity / 100 : 1;
    return { ...out, ...extra };
  }

  // Runs one registry effect over `input`; returns a new target (input released).
  applyEffect(category, id, input, params, timing, textures = {}, extra = {}) {
    const found = this.effectProgram(category, id);
    if (!found) return input;
    const output = this.gl.acquire(input.width, input.height);
    this.gl.pass(found.entry, {
      target: output,
      textures: { u_src: input, ...textures },
      uniforms: this.effectUniforms(found.effect, params, {
        u_resolution: [input.width, input.height],
        u_time: timing.time || 0,
        u_duration: timing.duration || 1,
        u_progress: timing.progress || 0,
        ...extra,
      }),
    });
    this.gl.release(input);
    return output;
  }

  copy(input) {
    const out = this.gl.acquire(input.width, input.height);
    this.gl.pass(this.gl.program("duplicate", DUPLICATE_FS), { target: out, textures: { u_src: input } });
    return out;
  }

  dataTexture(key, build) {
    let tex = this.dataTextures.get(key);
    if (tex) {
      this.dataTextures.delete(key);
    } else {
      const image = build();
      tex = this.gl.texture();
      this.gl.uploadPixels(tex, image.width, image.height, image.data);
    }
    this.dataTextures.set(key, tex);
    while (this.dataTextures.size > 32) {
      const [oldKey, old] = this.dataTextures.entries().next().value;
      this.gl.gl.deleteTexture(old.texture);
      this.dataTextures.delete(oldKey);
    }
    return tex;
  }

  matteTexture(key, mask, width, height) {
    const signature = `${width}x${height}:${JSON.stringify(mask)}`;
    let entry = this.mattes.get(key);
    if (!entry) {
      entry = { tex: this.gl.texture(), signature: "" };
      this.mattes.set(key, entry);
    }
    if (entry.signature !== signature) {
      this.gl.upload(entry.tex, drawMatte(mask, width, height));
      entry.signature = signature;
    }
    return entry.tex;
  }

  // Coverage of `mask` for a width x height picture, or null when the mask
  // has nothing to show yet (an open pen path, an empty brush or text).
  maskTarget(mask, width, height, key) {
    const found = mask?.id ? this.effectProgram("mask", mask.id) : null;
    if (!found) return null;
    const textures = {};
    if (found.effect.custom) {
      if (!hasMatte(mask)) return null;
      textures.u_matte = this.matteTexture(key, mask, width, height);
    }
    const target = this.gl.acquire(width, height);
    const center = mask.center || [0.5, 0.5];
    this.gl.pass(found.entry, {
      target,
      textures,
      // Mask centre comes from the UI with y down; shaders use y up.
      uniforms: this.effectUniforms(found.effect, { ...(mask.params || {}), feather: mask.feather || 0, invert: Boolean(mask.invert) }, {
        u_resolution: [width, height],
        u_center: [center[0], 1 - center[1]],
        u_size: mask.size || [0.5, 0.5],
        u_rotation: -(mask.rotation || 0),
      }),
    });
    return target;
  }

  // The colour pipeline of a clip or adjustment layer. `adjust.mask` limits
  // where the result shows.
  applyColor(input, adjust, timing, ctx, key) {
    const passes = colorPlan(adjust);
    if (!passes.length) return input;
    const original = adjust.mask?.id ? this.copy(input) : null;
    let current = input;
    for (const pass of passes) {
      if (pass.lutMaterial) {
        const text = ctx.materials?.[pass.lutMaterial]?.lut;
        const lut = text ? this.lutTexture(pass.lutMaterial, text) : null;
        if (!lut?.tex) continue;
        current = this.applyEffect(pass.category, pass.id, current, pass.params, timing, { u_lut: lut.tex }, { u_lutSize: lut.size, u_lutCols: lut.cols });
        continue;
      }
      const textures = {};
      for (const t of pass.textures || []) textures[t.uniform] = this.dataTexture(t.key, t.build);
      current = this.applyEffect(pass.category, pass.id, current, pass.params, timing, textures, pass.uniforms || {});
    }
    if (!original) return current;
    const cover = this.maskTarget(adjust.mask, current.width, current.height, `${key}:adjust`);
    if (!cover) {
      this.gl.release(original);
      return current;
    }
    const out = this.gl.acquire(current.width, current.height);
    this.gl.pass(this.gl.program("maskmix", MASK_MIX_FS), { target: out, textures: { u_base: original, u_top: current, u_mask: cover } });
    this.gl.release(original);
    this.gl.release(current);
    this.gl.release(cover);
    return out;
  }

  featherKey(input, amount) {
    const radius = Math.round((amount / 100) * Math.min(input.width, input.height) * 0.014);
    if (radius < 1) return input;
    const gl = this.gl;
    const middle = gl.acquire(input.width, input.height);
    gl.pass(gl.program("feather:h", FEATHER_H_FS), { target: middle, textures: { u_src: input }, uniforms: { u_step: [1 / input.width, 0], u_radius: radius } });
    const out = gl.acquire(input.width, input.height);
    gl.pass(gl.program("feather:v", FEATHER_V_FS), { target: out, textures: { u_src: input, u_pass: middle }, uniforms: { u_step: [0, 1 / input.height], u_radius: radius, u_edge: amount / 100 } });
    gl.release(middle);
    gl.release(input);
    return out;
  }

  // Keeps the last two video frames of a segment and blurs along the motion
  // between them. After a jump there is no previous frame and nothing blurs.
  flowBlur(input, layer, timing) {
    const id = layer.segment.id;
    const blur = layer.segment.motionBlur;
    let past = this.history.get(id);
    if (past && (past.current.width !== input.width || past.current.height !== input.height)) {
      this.gl.release(past.current);
      this.gl.release(past.previous);
      past = null;
    }
    if (!past) {
      past = { time: layer.sourceTime, current: this.copy(input), previous: null };
      this.history.set(id, past);
    } else if (past.time !== layer.sourceTime) {
      this.gl.release(past.previous);
      past.previous = Math.abs(layer.sourceTime - past.time) <= 100_000 ? past.current : null;
      if (!past.previous) this.gl.release(past.current);
      past.current = this.copy(input);
      past.time = layer.sourceTime;
    }
    if (!past.previous) return input;
    return this.applyEffect("motion", "flowblur", input, { amount: blur.blur ?? 50, blend: blur.blend ?? 100, direction: blur.direction || "both" }, timing, { u_prev: past.previous });
  }

  // Clip-space processing chain; returns a target at the clip's working size.
  processClip(layer, sourceTex, size, ctx = {}) {
    const gl = this.gl;
    const seg = layer.segment;
    const crop = seg.crop || { x: 0, y: 0, w: 1, h: 1 };
    let current = gl.acquire(size[0], size[1]);
    gl.pass(gl.program("crop", CROP_FS), { target: current, textures: { u_src: sourceTex }, uniforms: { u_crop: [crop.x, crop.y, crop.w, crop.h] } });
    const timing = { time: layer.local / 1e6, duration: seg.duration / 1e6, progress: layer.progress };
    if (seg.motionBlur?.on && (seg.motionBlur.blur ?? 50) > 0 && layer.material?.kind === "video") current = this.flowBlur(current, layer, timing);
    if (seg.chroma && seg.chroma.color) {
      current = this.applyEffect("key", "chroma", current, { ...seg.chroma, color: rgb(seg.chroma.color) }, timing);
      if (seg.chroma.feather > 0 && seg.chroma.intensity > 0) current = this.featherKey(current, seg.chroma.feather);
    }
    if (hasRetouch(seg.retouch)) {
      const r = seg.retouch;
      current = this.applyEffect("retouch", "retouch", current, { smooth: r.smooth || 0, whiten: r.whiten || 0, sharpen: r.sharpen || 0, tone: r.tone || 0, skinOnly: r.skinOnly !== false }, timing);
    }
    current = this.applyColor(current, seg.adjust, timing, ctx, seg.id);
    if (seg.filter?.id) current = this.applyEffect("filter", seg.filter.id, current, { intensity: seg.filter.intensity ?? 100, ...(seg.filter.params || {}) }, timing);
    for (const effect of seg.effects || []) {
      if (effect?.id) current = this.applyEffect("video", effect.id, current, effect.params || {}, timing);
    }
    const mask = this.maskTarget(seg.mask, current.width, current.height, seg.id);
    if (mask) {
      const out = gl.acquire(current.width, current.height);
      gl.pass(gl.program("mulalpha", MULTIPLY_ALPHA_FS), { target: out, textures: { u_src: current, u_mask: mask } });
      gl.release(mask);
      gl.release(current);
      current = out;
    }
    return current;
  }

  // Places `tex` (already cropped) on a transparent canvas-sized target.
  place(tex, layer, displaySize) {
    const gl = this.gl;
    const t = layer.transform || {};
    const target = gl.acquire(this.width, this.height);
    gl.pass(gl.program("place", PLACE_FS), {
      target,
      textures: { u_src: tex },
      uniforms: {
        u_canvas: [this.width, this.height],
        u_size: displaySize,
        u_center: [this.width / 2 + (t.x || 0) * (this.width / 2), this.height / 2 + (t.y || 0) * (this.height / 2)],
        u_rot: ((t.rotation || 0) * Math.PI) / 180,
        u_flip: [t.flipH ? -1 : 1, t.flipV ? -1 : 1],
        u_crop: [0, 0, 1, 1],
        u_opacity: 1,
        u_reveal: layer.type === "text" ? 1 : layer.reveal ?? 1,
        u_clip: layer.clip ? [layer.clip.left || 0, layer.clip.right || 0, layer.clip.top || 0, layer.clip.bottom || 0] : [0, 0, 0, 0],
      },
    });
    return target;
  }

  // Pixel size a layer is drawn at on the canvas.
  displaySize(layer, naturalWidth, naturalHeight, fit) {
    const t = layer.transform || {};
    const crop = layer.segment.crop || { w: 1, h: 1 };
    const w = naturalWidth * (crop.w || 1);
    const h = naturalHeight * (crop.h || 1);
    let base = 1;
    if (fit === "contain") base = Math.min(this.width / w, this.height / h);
    else if (fit === "cover") base = Math.max(this.width / w, this.height / h);
    else base = fit; // a number: scale from project pixels to preview pixels
    const scale = t.scale ?? 1;
    return [Math.max(1, w * base * scale * (t.scaleX ?? 1)), Math.max(1, h * base * scale * (t.scaleY ?? 1))];
  }

  // Draws a media/text/sticker layer onto a transparent canvas-sized target.
  drawLayer(layer, sources, projectScale, ctx = {}) {
    const gl = this.gl;
    let tex = null;
    let natural = null;
    let fit = "contain";
    if (layer.type === "media") {
      tex = this.mediaTexture(layer, sources);
      if (!tex) return null;
      const material = layer.material;
      natural = [tex.width > 1 ? tex.width : material.width || 16, tex.height > 1 ? tex.height : material.height || 9];
      if (material.rotation === 90 || material.rotation === 270 || material.rotation === -90) natural = [natural[0], natural[1]];
    } else if (this.textSource) {
      const rendered = this.textSource(layer, projectScale);
      if (!rendered) return null;
      tex = this.sourceTexture(`txt:${layer.segment.id}`, rendered.canvas);
      natural = [rendered.width / projectScale, rendered.height / projectScale];
      fit = projectScale;
    } else {
      return null;
    }
    const display = this.displaySize(layer, natural[0], natural[1], fit);
    const work = [Math.min(4096, Math.max(2, Math.round(Math.min(display[0], natural[0] * (layer.segment.crop?.w || 1)) ))), Math.min(4096, Math.max(2, Math.round(Math.min(display[1], natural[1] * (layer.segment.crop?.h || 1)))))];
    const processed = layer.type === "media" ? this.processClip(layer, tex, work, ctx) : this.processText(layer, tex, work);
    let placed = this.place(processed, layer, display);
    const blur = layer.segment.motionBlur;
    if (blur?.on && (blur.blur ?? 50) > 0 && ctx.project) placed = this.movementBlur(placed, processed, layer, natural, fit, ctx);
    gl.release(processed);
    return placed;
  }

  // Motion blur of keyframed or animated movement: the clip is placed at
  // several times inside the shutter window and the placements are averaged.
  movementBlur(sharp, processed, layer, natural, fit, ctx) {
    const gl = this.gl;
    const blur = layer.segment.motionBlur;
    const frame = 1e6 / (ctx.project.fps || 30);
    const shutter = frame * 2 * ((blur.blur ?? 50) / 100);
    const [from, to] = blur.direction === "forward" ? [0, 1] : blur.direction === "backward" ? [-1, 0] : [-0.5, 0.5];
    const count = Math.min(24, 8 * (blur.speed || 1));
    const getAnimation = (kind, id) => this.registry?.getEffect("animation", id);
    const pose = (l) => JSON.stringify([l.transform, l.reveal, l.clip]);
    const start = layer.segment.id;
    const poses = [];
    let moved = false;
    for (let i = 0; i < count; i += 1) {
      const t = ctx.frame.time + shutter * (from + ((to - from) * i) / (count - 1));
      let found = null;
      for (const l of resolveFrame(ctx.project, t, { getAnimation }).layers) {
        for (const candidate of l.type === "transition" ? [l.from, l.to] : [l]) if (candidate?.segment?.id === start && candidate.transform) found = candidate;
      }
      const sample = found || layer;
      if (pose(sample) !== pose(layer)) moved = true;
      poses.push(sample);
    }
    if (!moved) return sharp;
    let sum = null;
    poses.forEach((sample, i) => {
      const placed = this.place(processed, { ...sample, type: layer.type }, this.displaySize(sample, natural[0], natural[1], fit));
      if (!sum) {
        sum = placed;
        return;
      }
      const out = gl.acquire(this.width, this.height);
      gl.pass(gl.program("average", AVERAGE_FS), { target: out, textures: { u_base: sum, u_top: placed }, uniforms: { u_weight: 1 / (i + 1) } });
      gl.release(sum);
      gl.release(placed);
      sum = out;
    });
    const mixed = gl.acquire(this.width, this.height);
    gl.pass(gl.program("average", AVERAGE_FS), { target: mixed, textures: { u_base: sharp, u_top: sum }, uniforms: { u_weight: (blur.blend ?? 100) / 100 } });
    gl.release(sum);
    gl.release(sharp);
    return mixed;
  }

  processText(layer, tex, size) {
    const gl = this.gl;
    let current = gl.acquire(size[0], size[1]);
    gl.pass(gl.program("crop", CROP_FS), { target: current, textures: { u_src: tex }, uniforms: { u_crop: [0, 0, 1, 1] } });
    const seg = layer.segment;
    const timing = { time: layer.local / 1e6, duration: seg.duration / 1e6, progress: layer.progress };
    for (const effect of seg.effects || []) {
      if (effect?.id) current = this.applyEffect("video", effect.id, current, effect.params || {}, timing);
    }
    return current;
  }

  composite(base, top, blend = "normal", opacity = 1) {
    const gl = this.gl;
    const out = gl.acquire(this.width, this.height);
    const found = blend && blend !== "normal" ? this.effectProgram("blend", blend) : null;
    if (found) {
      // Library blend: its main() mixes u_top over u_base by u_intensity.
      gl.pass(found.entry, { target: out, textures: { u_base: base, u_top: top }, uniforms: { u_intensity: opacity, u_resolution: [this.width, this.height] } });
    } else {
      gl.pass(gl.program("composite:normal", compositeSource(null)), { target: out, textures: { u_base: base, u_top: top }, uniforms: { u_opacity: opacity } });
    }
    gl.release(base);
    return out;
  }

  // 3D LUT texture for a .cube text (cached per material).
  lutTexture(key, cubeText) {
    this.luts ||= new Map();
    let entry = this.luts.get(key);
    if (entry) return entry;
    try {
      const lut = (this.registry.parseLut || this.registry.parseCubeLut)(cubeText);
      const strip = this.registry.lutToStrip(lut);
      const tex = this.gl.texture();
      this.gl.uploadPixels(tex, strip.width, strip.height, strip.rgba);
      entry = { tex, size: strip.size, cols: strip.cols };
    } catch (error) {
      console.error("LUT", error);
      entry = { tex: null, size: 0, cols: 1 };
    }
    this.luts.set(key, entry);
    return entry;
  }

  applyLut(input, key, cubeText, intensity, timing) {
    const lut = this.lutTexture(key, cubeText);
    if (!lut.tex) return input;
    const found = this.effectProgram("filter", "lut");
    if (!found) return input;
    const output = this.gl.acquire(input.width, input.height);
    this.gl.pass(found.entry, {
      target: output,
      textures: { u_src: input, u_lut: lut.tex },
      uniforms: { ...this.effectUniforms(found.effect, { intensity }), u_lutSize: lut.size, u_lutCols: lut.cols, u_resolution: [input.width, input.height], u_time: timing.time || 0, u_progress: timing.progress || 0 },
    });
    this.gl.release(input);
    return output;
  }

  backgroundSpec(frame, project) {
    const mainLayer = frame.layers.find((layer) => layer.main && layer.type === "media") || frame.layers.find((layer) => layer.type === "transition")?.from;
    return { mainLayer, bg: mainLayer?.segment?.background || project.canvas.background || { type: "color", color: "#000000" } };
  }

  // Waits for a background image so an exported first frame is complete.
  async prepare(frame, sources, project) {
    const { bg } = this.backgroundSpec(frame, project);
    if (bg.type !== "image" || !bg.image) return;
    const material = { id: `bg:${bg.image}`, path: bg.image };
    if (sources.image(material)) return;
    const image = sources.images?.get(material.id);
    if (image && !image.complete) await new Promise((resolve) => {
      const done = () => resolve();
      image.addEventListener("load", done, { once: true });
      image.addEventListener("error", done, { once: true });
      setTimeout(done, 5000);
    });
  }

  // Draws `tex` over the whole target, scaled to cover it.
  cover(tex, size) {
    const gl = this.gl;
    const target = gl.acquire(size[0], size[1]);
    const scale = Math.max(size[0] / Math.max(1, tex.width), size[1] / Math.max(1, tex.height));
    gl.pass(gl.program("place", PLACE_FS), {
      target,
      textures: { u_src: tex },
      uniforms: { u_canvas: size, u_size: [tex.width * scale, tex.height * scale], u_center: [size[0] / 2, size[1] / 2], u_rot: 0, u_flip: [1, 1], u_crop: [0, 0, 1, 1], u_opacity: 1, u_reveal: 1, u_clip: [0, 0, 0, 0] },
    });
    return target;
  }

  patternTexture(id) {
    const key = `pattern:${id}:${this.width}x${this.height}`;
    return this.dataTextures.get(key) || (() => {
      const canvas = document.createElement("canvas");
      canvas.width = this.width;
      canvas.height = this.height;
      drawPattern(id, canvas.getContext("2d"), this.width, this.height);
      const tex = this.gl.texture();
      this.gl.upload(tex, canvas);
      this.dataTextures.set(key, tex);
      return tex;
    })();
  }

  // Canvas background for the main track: a colour, a blurred fill made from
  // the main clip, a pattern or a picture.
  background(frame, sources, project) {
    const gl = this.gl;
    const target = gl.acquire(this.width, this.height);
    const { mainLayer, bg } = this.backgroundSpec(frame, project);
    const color = bg.type === "color" ? [...rgb(bg.color || "#000000"), 1] : [0, 0, 0, 1];
    gl.pass(gl.program("fill", FILL_FS), { target, uniforms: { u_color: color } });
    let picture = null;
    if (bg.type === "pattern") picture = this.patternTexture(bg.pattern);
    else if (bg.type === "image" && bg.image) {
      const image = sources.image({ id: `bg:${bg.image}`, path: bg.image });
      if (image) picture = this.sourceTexture(`bg:${bg.image}`, image);
    }
    if (picture) {
      const covered = this.cover(picture, [this.width, this.height]);
      const full = this.composite(target, covered, "normal", 1);
      gl.release(covered);
      return full;
    }
    if (bg.type === "blur" && mainLayer) {
      const tex = this.mediaTexture(mainLayer, sources);
      if (tex) {
        const small = [Math.max(2, Math.round(this.width / 4)), Math.max(2, Math.round(this.height / 4))];
        let blurred = this.cover(tex, small);
        // Older projects and imports store the level as 0..1.
        const level = bg.blur ?? 50;
        const strength = Math.max(0.5, (level > 0 && level <= 1 ? level * 100 : level) / 25);
        for (let i = 0; i < 2; i += 1) {
          const h = gl.acquire(small[0], small[1]);
          gl.pass(gl.program("blur", BLUR_FS), { target: h, textures: { u_src: blurred }, uniforms: { u_dir: [strength / small[0], 0] } });
          gl.release(blurred);
          const v = gl.acquire(small[0], small[1]);
          gl.pass(gl.program("blur", BLUR_FS), { target: v, textures: { u_src: h }, uniforms: { u_dir: [0, strength / small[1]] } });
          gl.release(h);
          blurred = v;
        }
        const full = this.composite(target, blurred, "normal", 1);
        gl.release(blurred);
        return full;
      }
    }
    return target;
  }

  // Renders `frame` (from resolveFrame) and shows it on the canvas.
  // `sources.elementFor(layer)` returns the video/image element for a layer.
  // Returns the composite target if keep is true (caller must release it).
  render(frame, sources, project, { keep = false } = {}) {
    const gl = this.gl;
    const projectScale = this.width / project.canvas.width;
    const ctx = { frame, sources, project, materials: project.materials };
    let composite = this.background(frame, sources, project);
    for (const layer of frame.layers) {
      if (layer.type === "media" || layer.type === "text" || layer.type === "sticker") {
        const placed = this.drawLayer(layer, sources, projectScale, ctx);
        if (!placed) continue;
        composite = this.composite(composite, placed, layer.segment.blend || "normal", layer.opacity ?? 1);
        gl.release(placed);
      } else if (layer.type === "transition") {
        const from = layer.from && this.drawLayer(layer.from, sources, projectScale, ctx);
        const to = layer.to && this.drawLayer(layer.to, sources, projectScale, ctx);
        const fromFull = this.composite(this.background(frame, sources, project), from || gl.acquire(this.width, this.height), layer.from?.segment.blend || "normal", layer.from?.opacity ?? 1);
        const toFull = this.composite(this.background(frame, sources, project), to || gl.acquire(this.width, this.height), layer.to?.segment.blend || "normal", layer.to?.opacity ?? 1);
        if (from) gl.release(from);
        if (to) gl.release(to);
        const found = this.effectProgram("transition", layer.transition?.id || "mix");
        const mixed = gl.acquire(this.width, this.height);
        if (found) {
          gl.pass(found.entry, {
            target: mixed,
            textures: { u_from: fromFull, u_to: toFull },
            uniforms: this.effectUniforms(found.effect, layer.transition?.params || {}, { u_resolution: [this.width, this.height], u_progress: layer.progress, u_time: 0, u_duration: (layer.transition?.duration || 1e6) / 1e6 }),
          });
        } else {
          gl.pass(gl.program("copyfrom", `${COPY_FS.replace("u_matte", "u_unused")}`.replace("mix(u_unused, c.rgb, c.a), 1.0", "c.rgb, c.a")), { target: mixed, textures: { u_src: layer.progress < 0.5 ? fromFull : toFull } });
        }
        gl.release(fromFull);
        gl.release(toFull);
        gl.release(composite);
        composite = mixed;
      } else if (layer.type === "effect" || layer.type === "filter" || layer.type === "adjust") {
        const seg = layer.segment;
        const material = layer.material || {};
        const timing = { time: layer.local / 1e6, duration: seg.duration / 1e6, progress: layer.progress };
        if (layer.type === "effect") composite = this.applyEffect("video", material.effectId || seg.effectId, composite, seg.params || material.params || {}, timing);
        else if (layer.type === "filter" && (material.filterId === "lut" || material.lut)) composite = this.applyLut(composite, material.id, material.lut, seg.intensity ?? 100, timing);
        else if (layer.type === "filter") composite = this.applyEffect("filter", material.filterId || seg.filterId, composite, { intensity: seg.intensity ?? 100 }, timing);
        else composite = this.applyColor(composite, seg.adjust, timing, ctx, seg.id);
      }
    }
    gl.pass(gl.program("copy", COPY_FS), { target: null, textures: { u_src: composite }, uniforms: { u_matte: [0, 0, 0] } });
    if (keep) return composite;
    gl.release(composite);
    return null;
  }
}
