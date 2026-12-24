// Draws one resolved frame (see resolve.js) with WebGL2.
//
// Per media layer: source → crop → chroma key → adjust → filter → clip
// effects → mask → placed on the canvas with its transform → blended onto
// the composite with its blend mode and opacity. Effect/filter/adjust tracks
// then process the composite below them. A transition renders both clips on
// the canvas background and mixes them with the transition shader.

import { GL, HEADER, rgb } from "./gl.js";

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

const IDENTITY_ADJUST_KEYS = ["brightness", "contrast", "saturation", "exposure", "temperature", "tint", "highlights", "shadows", "whites", "blacks", "sharpen", "clarity", "vignette", "fade", "grain", "lightSensation", "hue"];

function hasAdjust(adjust) {
  return adjust && IDENTITY_ADJUST_KEYS.some((key) => Math.abs(adjust[key] || 0) > 1e-6);
}

export class Compositor {
  // registry: the module from effects/index.js ({ getEffect, buildFragmentShader, uniformValues, defaultParams })
  // textSource(layer, scale): returns { canvas, width, height } (pixels at the given scale) for text and stickers
  constructor(canvas, { registry = null, textSource = null, preserveDrawingBuffer = false } = {}) {
    this.gl = new GL(canvas, { preserveDrawingBuffer });
    this.registry = registry;
    this.textSource = textSource;
    this.sourceTextures = new Map();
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

  forgetSource(key) {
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
  applyEffect(category, id, input, params, timing, textures = {}) {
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
      }),
    });
    this.gl.release(input);
    return output;
  }

  // Clip-space processing chain; returns a target at the clip's working size.
  processClip(layer, sourceTex, size) {
    const gl = this.gl;
    const seg = layer.segment;
    const crop = seg.crop || { x: 0, y: 0, w: 1, h: 1 };
    let current = gl.acquire(size[0], size[1]);
    gl.pass(gl.program("crop", CROP_FS), { target: current, textures: { u_src: sourceTex }, uniforms: { u_crop: [crop.x, crop.y, crop.w, crop.h] } });
    const timing = { time: layer.local / 1e6, duration: seg.duration / 1e6, progress: layer.progress };
    if (seg.chroma && seg.chroma.color) {
      current = this.applyEffect("key", "chroma", current, { ...seg.chroma, color: rgb(seg.chroma.color) }, timing);
    }
    if (hasAdjust(seg.adjust)) current = this.applyEffect("adjust", "adjust", current, seg.adjust, timing);
    if (seg.filter?.id) current = this.applyEffect("filter", seg.filter.id, current, { intensity: seg.filter.intensity ?? 100, ...(seg.filter.params || {}) }, timing);
    for (const effect of seg.effects || []) {
      if (effect?.id) current = this.applyEffect("video", effect.id, current, effect.params || {}, timing);
    }
    if (seg.mask?.id) {
      const found = this.effectProgram("mask", seg.mask.id);
      if (found) {
        const mask = gl.acquire(current.width, current.height);
        gl.pass(found.entry, {
          target: mask,
          // Mask centre comes from the UI with y down; shaders use y up.
          uniforms: this.effectUniforms(found.effect, { ...(seg.mask.params || {}), feather: seg.mask.feather || 0, invert: Boolean(seg.mask.invert) }, {
            u_resolution: [current.width, current.height],
            u_center: [(seg.mask.center || [0.5, 0.5])[0], 1 - (seg.mask.center || [0.5, 0.5])[1]],
            u_size: seg.mask.size || [0.5, 0.5],
            u_rotation: -(seg.mask.rotation || 0),
          }),
        });
        const out = gl.acquire(current.width, current.height);
        gl.pass(gl.program("mulalpha", MULTIPLY_ALPHA_FS), { target: out, textures: { u_src: current, u_mask: mask } });
        gl.release(mask);
        gl.release(current);
        current = out;
      }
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
  drawLayer(layer, sources, projectScale) {
    const gl = this.gl;
    let tex = null;
    let natural = null;
    let fit = "contain";
    if (layer.type === "media") {
      const element = sources.elementFor(layer);
      if (!element) return null;
      tex = this.sourceTexture(layer.segment.id, element);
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
    const processed = layer.type === "media" ? this.processClip(layer, tex, work) : this.processText(layer, tex, work);
    const placed = this.place(processed, layer, display);
    gl.release(processed);
    return placed;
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
      const lut = this.registry.parseCubeLut(cubeText);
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

  // Canvas background for the main track: a colour, or a blurred fill made
  // from the main clip.
  background(frame, sources, project) {
    const gl = this.gl;
    const target = gl.acquire(this.width, this.height);
    const mainLayer = frame.layers.find((layer) => layer.main && layer.type === "media") || frame.layers.find((layer) => layer.type === "transition")?.from;
    const bg = mainLayer?.segment?.background || project.canvas.background || { type: "color", color: "#000000" };
    const color = bg.type === "color" ? [...rgb(bg.color || "#000000"), 1] : [0, 0, 0, 1];
    gl.pass(gl.program("fill", FILL_FS), { target, uniforms: { u_color: color } });
    if (bg.type === "blur" && mainLayer) {
      const element = sources.elementFor(mainLayer);
      if (element) {
        const tex = this.sourceTexture(mainLayer.segment.id, element);
        const small = [Math.max(2, Math.round(this.width / 4)), Math.max(2, Math.round(this.height / 4))];
        const cover = gl.acquire(small[0], small[1]);
        const scale = Math.max(small[0] / Math.max(1, tex.width), small[1] / Math.max(1, tex.height));
        gl.pass(gl.program("place", PLACE_FS), {
          target: cover,
          textures: { u_src: tex },
          uniforms: { u_canvas: small, u_size: [tex.width * scale, tex.height * scale], u_center: [small[0] / 2, small[1] / 2], u_rot: 0, u_flip: [1, 1], u_crop: [0, 0, 1, 1], u_opacity: 1, u_reveal: 1 },
        });
        let blurred = cover;
        const strength = Math.max(0.5, (bg.blur ?? 50) / 25);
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
    let composite = this.background(frame, sources, project);
    for (const layer of frame.layers) {
      if (layer.type === "media" || layer.type === "text" || layer.type === "sticker") {
        const placed = this.drawLayer(layer, sources, projectScale);
        if (!placed) continue;
        composite = this.composite(composite, placed, layer.segment.blend || "normal", layer.opacity ?? 1);
        gl.release(placed);
      } else if (layer.type === "transition") {
        const from = layer.from && this.drawLayer(layer.from, sources, projectScale);
        const to = layer.to && this.drawLayer(layer.to, sources, projectScale);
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
        else if (hasAdjust(seg.adjust)) composite = this.applyEffect("adjust", "adjust", composite, seg.adjust, timing);
      }
    }
    gl.pass(gl.program("copy", COPY_FS), { target: null, textures: { u_src: composite }, uniforms: { u_matte: [0, 0, 0] } });
    if (keep) return composite;
    gl.release(composite);
    return null;
  }
}
