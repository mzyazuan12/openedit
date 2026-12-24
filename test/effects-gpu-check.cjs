// Real-GPU check of the effect library.
//
//   npx electron test/effects-gpu-check.cjs
//
// Opens a hidden window with WebGL2, compiles and links every shader in the
// registry, renders each one against procedural test images and asserts:
//   - no compile / link errors
//   - adjust at zero params is an identity (max channel error <= 2/255)
//   - every transition (endpoint guard OFF) equals u_from at progress 0 and
//     u_to at progress 1 (<= 2/255), and is close to them just inside the ends
//   - every filter at intensity 0 is an identity; at its default it changes the image
//   - an identity LUT is an identity; an inverting LUT inverts
//   - blend "normal" at intensity 1 equals top; every blend at intensity 0 equals base;
//     several separable modes match a JS reference
//   - masks: inside / outside sample points, invert flips them
//   - chroma key removes the green patch and keeps the rest
//   - no video effect or transition renders blank at mid progress
// Prints a JSON summary, writes contact sheets to the temp folder, and
// exits non-zero on any failure.

const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const OUT_DIR = require("node:os").tmpdir();
const SHEET = path.join(OUT_DIR, "effects-sheet.png");
const FILTER_SHEET = path.join(OUT_DIR, "filters-sheet.png");

app.commandLine.appendSwitch("ignore-gpu-blocklist");

async function buildJobs() {
  const reg = await import(pathToFileURL(path.join(__dirname, "../src/engine/effects/index.js")).href);
  const lutMod = await import(pathToFileURL(path.join(__dirname, "../src/engine/effects/filter/lut.js")).href);
  const shaders = [];
  const add = (key, effect, opts) => {
    shaders.push({ key, category: effect.category, id: effect.id, src: reg.buildFragmentShader(effect, opts), uniforms: reg.uniformList(effect) });
    return key;
  };
  const tests = [];
  const T = (t) => tests.push(t);
  const uv = (effect, params) => reg.uniformValues(effect, { ...reg.defaultParams(effect), ...params });

  // Adjust.
  for (const e of reg.listEffects("adjust")) {
    const k = add(`adjust/${e.id}`, e);
    T({ kind: "identity", name: `adjust/${e.id} zero`, shader: k, uniforms: uv(e, {}), expect: "A", tol: 2 });
    for (const p of e.params) {
      for (const v of p.min < 0 ? [p.min, p.max] : [p.max]) {
        T({ kind: "changes", name: `adjust/${e.id} ${p.key}=${v}`, shader: k, uniforms: uv(e, { [p.key]: v }), minDiff: 3 });
      }
    }
  }
  // Filters.
  const lutIdentity = lutMod.lutToStrip(lutMod.identityLut(33));
  const invLut = lutMod.identityLut(17);
  for (let i = 0; i < invLut.data.length; i++) invLut.data[i] = 1 - invLut.data[i];
  const lutInvert = lutMod.lutToStrip(invLut);
  const lutGrid = lutMod.lutToStrip(lutMod.identityLut(33), { maxWidth: 200 }); // forces the wrapped grid layout
  for (const e of reg.listEffects("filter")) {
    const k = add(`filter/${e.id}`, e);
    if (e.id === "lut") {
      const extra = (l) => ({ u_lutSize: l.size, u_lutCols: l.cols });
      T({ kind: "identity", name: "filter/lut intensity 0", shader: k, uniforms: { ...uv(e, { intensity: 0 }), ...extra(lutInvert) }, lut: "invert", expect: "A", tol: 2 });
      T({ kind: "identity", name: "filter/lut identity strip", shader: k, uniforms: { ...uv(e, { intensity: 100 }), ...extra(lutIdentity) }, lut: "identity", expect: "A", tol: 2 });
      T({ kind: "identity", name: "filter/lut identity grid", shader: k, uniforms: { ...uv(e, { intensity: 100 }), ...extra(lutGrid) }, lut: "grid", expect: "A", tol: 2 });
      T({ kind: "identity", name: "filter/lut invert", shader: k, uniforms: { ...uv(e, { intensity: 100 }), ...extra(lutInvert) }, lut: "invert", expect: "invA", tol: 3 });
      continue;
    }
    T({ kind: "identity", name: `filter/${e.id} intensity 0`, shader: k, uniforms: uv(e, { intensity: 0 }), expect: "A", tol: 2 });
    T({ kind: "changes", name: `filter/${e.id} default`, shader: k, uniforms: uv(e, {}), minDiff: 6 });
  }
  // Transitions: raw bodies (no endpoint guard) must meet the endpoints on their own.
  for (const e of reg.listEffects("transition")) {
    const raw = add(`transition/${e.id}#raw`, e, { endpointGuard: false });
    add(`transition/${e.id}`, e);
    const u = uv(e, {});
    T({ kind: "identity", name: `transition/${e.id} p=0`, shader: raw, uniforms: { ...u, u_progress: 0 }, expect: "A", tol: 2 });
    T({ kind: "identity", name: `transition/${e.id} p=1`, shader: raw, uniforms: { ...u, u_progress: 1 }, expect: "B", tol: 2 });
    T({ kind: "near", name: `transition/${e.id} p=0.002`, shader: raw, uniforms: { ...u, u_progress: 0.002 }, expect: "A", meanTol: 6 });
    T({ kind: "near", name: `transition/${e.id} p=0.998`, shader: raw, uniforms: { ...u, u_progress: 0.998 }, expect: "B", meanTol: 6 });
    for (const p of [0.25, 0.75, e.preview?.progress ?? 0.5]) T({ kind: "notBlank", name: `transition/${e.id} p=${p}`, shader: raw, uniforms: { ...u, u_progress: p } });
  }
  // Video effects.
  for (const e of reg.listEffects("video")) {
    const k = add(`video/${e.id}`, e);
    for (const t of [0, 1.25, 2.7]) T({ kind: "notBlank", name: `video/${e.id} t=${t}`, shader: k, uniforms: { ...uv(e, {}), u_time: t, u_progress: t / 4 } });
  }
  // Blends.
  const REF = {
    multiply: (b, t) => b * t,
    screen: (b, t) => b + t - b * t,
    darken: (b, t) => Math.min(b, t),
    lighten: (b, t) => Math.max(b, t),
    difference: (b, t) => Math.abs(b - t),
    add: (b, t) => Math.min(1, b + t),
    subtract: (b, t) => Math.max(0, b - t),
    exclusion: (b, t) => b + t - 2 * b * t,
    "linear-burn": (b, t) => Math.max(0, b + t - 1),
  };
  for (const e of reg.listEffects("blend")) {
    const k = add(`blend/${e.id}`, e);
    T({ kind: "identity", name: `blend/${e.id} intensity 0`, shader: k, uniforms: { u_intensity: 0 }, expect: "A", tol: 2 });
    if (e.id === "normal") T({ kind: "identity", name: "blend/normal intensity 1", shader: k, uniforms: { u_intensity: 1 }, expect: "B", tol: 2 });
    if (REF[e.id]) T({ kind: "reference", name: `blend/${e.id} reference`, shader: k, uniforms: { u_intensity: 1 }, ref: REF[e.id].toString(), tol: 2 });
    T({ kind: "notBlank", name: `blend/${e.id} renders`, shader: k, uniforms: { u_intensity: 1 } });
  }
  // Masks: [inside points, outside points] in uv.
  const MASK_POINTS = {
    linear: [[[0.5, 0.2]], [[0.5, 0.8]]],
    mirror: [[[0.5, 0.5], [0.1, 0.55]], [[0.5, 0.9], [0.5, 0.1]]],
    circle: [[[0.5, 0.5], [0.6, 0.5]], [[0.05, 0.05], [0.95, 0.9]]],
    rectangle: [[[0.5, 0.5], [0.7, 0.7]], [[0.9, 0.5], [0.5, 0.1]]],
    heart: [[[0.5, 0.5], [0.42, 0.62]], [[0.5, 0.9], [0.1, 0.1]]],
    star: [[[0.5, 0.5], [0.5, 0.7]], [[0.6, 0.72], [0.1, 0.1]]],
    filmstrip: [[[0.5, 0.31], [0.5, 0.69]], [[0.5, 0.5], [0.5, 0.95]]],
    // Canvas-drawn masks sample a test matte that keeps the central box.
    text: [[[0.5, 0.5], [0.6, 0.4]], [[0.05, 0.05], [0.95, 0.9]]],
    brush: [[[0.5, 0.5], [0.6, 0.4]], [[0.05, 0.05], [0.95, 0.9]]],
    pen: [[[0.5, 0.5], [0.6, 0.4]], [[0.05, 0.05], [0.95, 0.9]]],
  };
  for (const e of reg.listEffects("mask")) {
    const k = add(`mask/${e.id}`, e);
    const d = e.maskDefaults || { center: [0.5, 0.5], size: [0.5, 0.5], rotation: 0 };
    const base = { u_center: d.center, u_size: d.size, u_rotation: d.rotation };
    const pts = MASK_POINTS[e.id];
    if (!pts) {
      T({ kind: "fail", name: `mask/${e.id} has no test points` });
      continue;
    }
    T({ kind: "mask", name: `mask/${e.id}`, shader: k, uniforms: { ...uv(e, {}), ...base }, inside: pts[0], outside: pts[1] });
    T({ kind: "mask", name: `mask/${e.id} inverted`, shader: k, uniforms: { ...uv(e, { invert: true }), ...base }, inside: pts[1], outside: pts[0] });
    T({ kind: "mask", name: `mask/${e.id} feathered`, shader: k, uniforms: { ...uv(e, { feather: 10 }), ...base }, inside: pts[0], outside: pts[1], loose: true });
  }
  // Key.
  for (const e of reg.listEffects("key")) {
    const k = add(`key/${e.id}`, e);
    T({ kind: "identity", name: `key/${e.id} strength 0`, shader: k, uniforms: uv(e, { intensity: 0 }), expect: "A", tol: 2 });
    T({ kind: "chroma", name: `key/${e.id} default`, shader: k, uniforms: uv(e, {}) });
  }

  const sheetTiles = [
    ...reg.listEffects("video").map((e) => ({ label: `fx ${e.name}`, shader: `video/${e.id}`, uniforms: { ...uv(e, {}), u_time: 1.25, u_progress: 0.4 } })),
    ...reg.listEffects("transition").map((e) => ({ label: `tr ${e.name}`, shader: `transition/${e.id}`, uniforms: { ...uv(e, {}), u_progress: e.preview?.progress ?? 0.5, u_time: 1 } })),
  ];
  const adjust = reg.listEffects("adjust")[0];
  const filterTiles = [
    ...reg.listEffects("filter").filter((e) => e.id !== "lut").map((e) => ({ label: `${e.group}: ${e.name}`, shader: `filter/${e.id}`, uniforms: { ...uv(e, { intensity: 100 }), u_time: 1 } })),
    ...adjust.params.flatMap((p) =>
      (p.min < 0 ? [p.min, p.max] : [p.max]).map((v) => ({ label: `adjust ${p.key} ${v}`, shader: "adjust/adjust", uniforms: { ...uv(adjust, { [p.key]: v }), u_time: 1 } })),
    ),
    ...reg.listEffects("blend").map((e) => ({ label: `blend ${e.name}`, shader: `blend/${e.id}`, uniforms: { u_intensity: 1 } })),
    ...reg.listEffects("mask").map((e) => ({ label: `mask ${e.name}`, shader: `mask/${e.id}`, uniforms: { ...uv(e, { feather: 4 }), u_center: (e.maskDefaults || {}).center || [0.5, 0.5], u_size: (e.maskDefaults || {}).size || [0.5, 0.5], u_rotation: 0 } })),
    ...reg.listEffects("key").map((e) => ({ label: `key ${e.name}`, shader: `key/${e.id}`, uniforms: uv(e, {}), checker: true })),
  ];
  return { shaders, tests, sheetTiles, filterTiles, luts: { identity: lutIdentity, invert: lutInvert, grid: lutGrid } };
}

// ---------------------------------------------------------------------------
// Runs inside the hidden window. Must be self-contained.
function rendererMain(job) {
  const W = 128;
  const H = 72;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: false });
  if (!gl) return { fatal: "no WebGL2" };
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const info = { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), version: gl.getParameter(gl.VERSION) };

  // ---- procedural test images (row 0 = bottom, matching texture v = 0) ----
  function makeImage(w, h, fn) {
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = fn((x + 0.5) / w, (y + 0.5) / h, x, y);
        const o = (y * w + x) * 4;
        px[o] = Math.round(Math.min(1, Math.max(0, c[0])) * 255);
        px[o + 1] = Math.round(Math.min(1, Math.max(0, c[1])) * 255);
        px[o + 2] = Math.round(Math.min(1, Math.max(0, c[2])) * 255);
        px[o + 3] = 255;
      }
    return { w, h, px };
  }
  const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  // "From": a sunset landscape with a green-screen patch and colour ramps.
  function sceneA(u, v, aspect, withKeyPatch) {
    let c = mixc([1.0, 0.55, 0.25], [0.22, 0.42, 0.85], sstep(0.45, 1.0, v));
    const sx = (u - 0.68) * aspect;
    const sy = v - 0.62;
    const sun = Math.sqrt(sx * sx + sy * sy);
    c = mixc(c, [1, 0.93, 0.7], 1 - sstep(0.07, 0.085, sun));
    c = mixc(c, [1, 0.8, 0.5], 0.35 * Math.exp(-sun * 6));
    const ridge1 = 0.5 + 0.08 * Math.sin(u * 9.0) + 0.04 * Math.sin(u * 23.0 + 1.0);
    if (v < ridge1) c = mixc([0.35, 0.3, 0.45], [0.25, 0.22, 0.35], (ridge1 - v) * 3);
    const ridge2 = 0.36 + 0.06 * Math.sin(u * 5.0 + 2.0) + 0.02 * Math.sin(u * 31.0);
    if (v < ridge2) c = mixc([0.2, 0.45, 0.22], [0.1, 0.3, 0.12], (ridge2 - v) * 3);
    if (v < 0.2) {
      c = mixc([0.12, 0.38, 0.15], [0.3, 0.55, 0.2], v / 0.2);
      if (hash(Math.floor(u * 60), Math.floor(v * 30)) > 0.85) c = [[0.95, 0.3, 0.4], [1, 0.85, 0.2], [0.9, 0.9, 1]][Math.floor(hash(u * 9, v * 7) * 3)];
    }
    // Tree.
    const tx = (u - 0.22) * aspect;
    if (Math.abs(tx) < 0.012 && v < 0.42 && v > 0.15) c = [0.3, 0.2, 0.12];
    const crown = Math.sqrt(tx * tx + (v - 0.45) * (v - 0.45));
    if (crown < 0.09) c = mixc([0.1, 0.4, 0.15], [0.2, 0.55, 0.2], (0.45 - v + 0.09) * 5);
    if (withKeyPatch && u > 0.04 && u < 0.18 && v > 0.62 && v < 0.92) c = [0, 177 / 255, 64 / 255];
    // Full-range ramps along the bottom for identity checks.
    if (v < 0.06) c = [u, 1 - u, (u * 3) % 1];
    return c;
  }
  // "To": a night city with lit windows, a moon and stars.
  function sceneB(u, v, aspect) {
    let c = mixc([0.18, 0.1, 0.3], [0.02, 0.03, 0.12], v);
    if (hash(Math.floor(u * 200), Math.floor(v * 120)) > 0.992) c = [1, 1, 0.9];
    const mx = (u - 0.25) * aspect;
    const moon = Math.sqrt(mx * mx + (v - 0.78) * (v - 0.78));
    c = mixc(c, [0.95, 0.95, 0.85], 1 - sstep(0.06, 0.068, moon));
    const bi = Math.floor(u * 14);
    const bh = 0.25 + 0.4 * hash(bi, 1);
    if (v < bh) {
      c = mixc([0.08, 0.08, 0.14], [0.14, 0.12, 0.2], hash(bi, 2));
      const wx = (u * 14) % 1;
      const wy = (v * 30) % 1;
      if (wx > 0.2 && wx < 0.8 && wy > 0.3 && wy < 0.75 && hash(Math.floor(u * 70), Math.floor(v * 30)) > 0.45) {
        c = [[1, 0.85, 0.4], [0.5, 0.85, 1], [1, 0.45, 0.6]][Math.floor(hash(Math.floor(u * 70), Math.floor(v * 31)) * 3)];
      }
    }
    if (v < 0.06) c = [1 - u, (u * 2) % 1, u];
    return c;
  }
  const imgA = makeImage(W, H, (u, v) => sceneA(u, v, W / H, true));
  const imgB = makeImage(W, H, (u, v) => sceneB(u, v, W / H));
  const TW = 256;
  const TH = 144;
  const sheetA = makeImage(TW, TH, (u, v) => sceneA(u, v, TW / TH, false));
  const sheetB = makeImage(TW, TH, (u, v) => sceneB(u, v, TW / TH));
  const sheetKey = makeImage(TW, TH, (u, v) => sceneA(u, v, TW / TH, true));

  function texFrom(img) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, img.w, img.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, img.px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const texA = texFrom(imgA);
  const texB = texFrom(imgB);
  const texSA = texFrom(sheetA);
  const texSB = texFrom(sheetB);
  const texSK = texFrom(sheetKey);
  const texMatte = texFrom(makeImage(W, H, (u, v) => (u > 0.3 && u < 0.7 && v > 0.3 && v < 0.7 ? [1, 1, 1] : [0, 0, 0])));
  const lutTex = {};
  for (const [name, l] of Object.entries(job.luts)) lutTex[name] = texFrom({ w: l.width, h: l.height, px: new Uint8Array(Object.values(l.rgba)) });

  // ---- programs ----
  const VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return { error: gl.getShaderInfoLog(s) || "compile failed" };
    return { shader: s };
  }
  const vs = compile(gl.VERTEX_SHADER, VS);
  if (vs.error) return { fatal: "vertex: " + vs.error };
  const programs = {};
  const errors = [];
  for (const sh of job.shaders) {
    const fs = compile(gl.FRAGMENT_SHADER, sh.src);
    if (fs.error) {
      errors.push({ shader: sh.key, stage: "compile", log: fs.error.slice(0, 600) });
      continue;
    }
    const p = gl.createProgram();
    gl.attachShader(p, vs.shader);
    gl.attachShader(p, fs.shader);
    gl.bindAttribLocation(p, 0, "a_pos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      errors.push({ shader: sh.key, stage: "link", log: (gl.getProgramInfoLog(p) || "link failed").slice(0, 600) });
      continue;
    }
    programs[sh.key] = { program: p, uniforms: sh.uniforms };
  }

  // ---- render ----
  const fbos = {};
  function target(w, h) {
    const key = `${w}x${h}`;
    if (fbos[key]) return fbos[key];
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    fbos[key] = fb;
    return fb;
  }
  function render(shaderKey, uniforms, w, h, textures) {
    const prog = programs[shaderKey];
    if (!prog) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target(w, h));
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(prog.program);
    const base = { u_resolution: [w, h], u_time: 1, u_duration: 4, u_progress: 0.5, u_intensity: 1, u_center: [0.5, 0.5], u_size: [0.5, 0.5], u_rotation: 0, u_feather: 0, u_invert: 0, u_lutSize: 0, u_lutCols: 1 };
    const vals = { ...base, ...uniforms };
    let unit = 0;
    for (const u of prog.uniforms) {
      const loc = gl.getUniformLocation(prog.program, u.name);
      if (!loc) continue;
      const v = vals[u.name];
      if (u.type === "sampler2D") {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, textures[u.name] || textures.u_src);
        gl.uniform1i(loc, unit);
        unit++;
      } else if (u.type === "float") gl.uniform1f(loc, Number(v) || 0);
      else if (u.type === "vec2") gl.uniform2fv(loc, v || [0, 0]);
      else if (u.type === "vec3") gl.uniform3fv(loc, v || [0, 0, 0]);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
  const testTextures = (lut) => ({ u_src: texA, u_from: texA, u_to: texB, u_base: texA, u_top: texB, u_lut: lutTex[lut] || lutTex.identity, u_matte: texMatte });

  function maxDiff(a, b, rgbOnly) {
    let m = 0;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      if (rgbOnly && i % 4 === 3) continue;
      const d = Math.abs(a[i] - b[i]);
      if (d > m) m = d;
      sum += d;
    }
    return { max: m, mean: sum / (rgbOnly ? (a.length * 3) / 4 : a.length) };
  }
  function stats(px) {
    let sum = 0;
    let sq = 0;
    const n = px.length / 4;
    for (let i = 0; i < px.length; i += 4) {
      const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
      sum += l;
      sq += l * l;
    }
    const mean = sum / n;
    return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
  }
  const invA = imgA.px.map((v, i) => (i % 4 === 3 ? v : 255 - v));
  const at = (px, w, h, u, v) => {
    const x = Math.min(w - 1, Math.floor(u * w));
    const y = Math.min(h - 1, Math.floor(v * h));
    return px[(y * w + x) * 4] / 255;
  };

  const results = [];
  for (const t of job.tests) {
    const r = { name: t.name, kind: t.kind, ok: false };
    results.push(r);
    if (t.kind === "fail") continue;
    const px = render(t.shader, t.uniforms, W, H, testTextures(t.lut));
    if (!px) {
      r.error = "shader did not build";
      continue;
    }
    if (t.kind === "identity" || t.kind === "near") {
      const ref = t.expect === "A" ? imgA.px : t.expect === "B" ? imgB.px : invA;
      const d = maxDiff(px, ref, false);
      r.max = d.max;
      r.mean = +d.mean.toFixed(3);
      r.ok = t.kind === "identity" ? d.max <= t.tol : d.mean <= t.meanTol;
    } else if (t.kind === "changes") {
      const d = maxDiff(px, imgA.px, true);
      const s = stats(px);
      r.max = d.max;
      r.std = +s.std.toFixed(1);
      r.ok = d.max >= t.minDiff && s.std > 4;
    } else if (t.kind === "notBlank") {
      const s = stats(px);
      r.mean = +s.mean.toFixed(1);
      r.std = +s.std.toFixed(1);
      r.ok = s.std > 6 && s.mean > 4 && s.mean < 251;
    } else if (t.kind === "reference") {
      const f = new Function(`return (${t.ref})`)();
      let m = 0;
      for (let i = 0; i < px.length; i++) {
        if (i % 4 === 3) continue;
        const e = Math.round(Math.min(1, Math.max(0, f(imgA.px[i] / 255, imgB.px[i] / 255))) * 255);
        m = Math.max(m, Math.abs(e - px[i]));
      }
      r.max = m;
      r.ok = m <= t.tol;
    } else if (t.kind === "mask") {
      const ins = t.inside.map(([u, v]) => at(px, W, H, u, v));
      const outs = t.outside.map(([u, v]) => at(px, W, H, u, v));
      r.inside = ins.map((x) => +x.toFixed(3));
      r.outside = outs.map((x) => +x.toFixed(3));
      const hi = t.loose ? 0.6 : 0.98;
      const lo = t.loose ? 0.4 : 0.02;
      r.ok = ins.every((x) => x >= hi) && outs.every((x) => x <= lo);
    } else if (t.kind === "chroma") {
      let greenA = 0;
      let greenN = 0;
      let otherA = 0;
      let otherN = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const u = (x + 0.5) / W;
          const v = (y + 0.5) / H;
          const a = px[(y * W + x) * 4 + 3] / 255;
          if (u > 0.06 && u < 0.16 && v > 0.65 && v < 0.89) {
            greenA += a;
            greenN++;
          } else if (u > 0.3 && v > 0.1) {
            otherA += a;
            otherN++;
          }
        }
      r.greenAlpha = +(greenA / greenN).toFixed(3);
      r.otherAlpha = +(otherA / otherN).toFixed(3);
      r.ok = greenA / greenN < 0.05 && otherA / otherN > 0.95;
    }
  }

  // ---- contact sheets ----
  function sheet(tiles, cols, opts = {}) {
    const LBL = 18;
    const rows = Math.ceil(tiles.length / cols);
    const c2 = document.createElement("canvas");
    c2.width = cols * TW;
    c2.height = rows * (TH + LBL);
    const ctx = c2.getContext("2d");
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, c2.width, c2.height);
    const blank = [];
    tiles.forEach((tile, i) => {
      const textures = { u_src: tile.checker ? texSK : texSA, u_from: texSA, u_to: texSB, u_base: texSA, u_top: texSB, u_lut: lutTex.identity, u_matte: texMatte };
      const px = render(tile.shader, tile.uniforms, TW, TH, textures);
      const x0 = (i % cols) * TW;
      const y0 = Math.floor(i / cols) * (TH + LBL);
      if (px) {
        const s = stats(px);
        if (s.std < 6 || s.mean < 4) blank.push(tile.label);
        const img = ctx.createImageData(TW, TH);
        for (let y = 0; y < TH; y++)
          for (let x = 0; x < TW; x++) {
            const src = ((TH - 1 - y) * TW + x) * 4;
            const dst = (y * TW + x) * 4;
            let a = px[src + 3] / 255;
            // Show alpha over a checkerboard.
            const chk = ((x >> 3) + (y >> 3)) % 2 ? 200 : 140;
            for (let k = 0; k < 3; k++) img.data[dst + k] = px[src + k] * a + chk * (1 - a);
            img.data[dst + 3] = 255;
          }
        ctx.putImageData(img, x0, y0);
      } else {
        ctx.fillStyle = "#a00";
        ctx.fillRect(x0, y0, TW, TH);
      }
      ctx.fillStyle = "#ddd";
      ctx.font = "12px -apple-system, Helvetica, sans-serif";
      ctx.fillText(tile.label, x0 + 4, y0 + TH + 13);
    });
    return { png: c2.toDataURL("image/png"), blank };
  }
  const fx = sheet(job.sheetTiles, 10);
  const flt = sheet(job.filterTiles, 10);
  return { info, errors, results, sheet: fx.png, sheetBlank: fx.blank, filterSheet: flt.png, filterBlank: flt.blank, compiled: Object.keys(programs).length, shaders: job.shaders.length };
}

async function main() {
  const job = await buildJobs();
  const win = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { backgroundThrottling: false, offscreen: false } });
  await win.loadURL("data:text/html,<!doctype html><html><body></body></html>");
  // Uint8Arrays do not survive JSON; send them as plain arrays.
  const payload = { ...job, luts: Object.fromEntries(Object.entries(job.luts).map(([k, l]) => [k, { ...l, rgba: Array.from(l.rgba) }])) };
  const res = await win.webContents.executeJavaScript(
    `(() => { try { return (${rendererMain.toString()})(${JSON.stringify(payload)}); } catch (e) { return { fatal: String((e && e.stack) || e) }; } })()`,
  );
  if (res.fatal) {
    console.log(JSON.stringify({ ok: false, fatal: res.fatal }, null, 2));
    return 1;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(SHEET, Buffer.from(res.sheet.split(",")[1], "base64"));
  fs.writeFileSync(FILTER_SHEET, Buffer.from(res.filterSheet.split(",")[1], "base64"));
  const failed = res.results.filter((r) => !r.ok);
  const byKind = {};
  for (const r of res.results) {
    byKind[r.kind] ??= { pass: 0, fail: 0 };
    byKind[r.kind][r.ok ? "pass" : "fail"]++;
  }
  const counts = {};
  for (const s of job.shaders) if (!s.key.endsWith("#raw")) counts[s.category] = (counts[s.category] || 0) + 1;
  const summary = {
    ok: res.errors.length === 0 && failed.length === 0 && res.sheetBlank.length === 0,
    gpu: res.info,
    shaders: res.shaders,
    compiled: res.compiled,
    effectsPerCategory: counts,
    compileErrors: res.errors,
    tests: res.results.length,
    byKind,
    failures: failed,
    blankSheetTiles: res.sheetBlank,
    blankFilterSheetTiles: res.filterBlank,
    sheet: SHEET,
    filterSheet: FILTER_SHEET,
  };
  console.log(JSON.stringify(summary, null, 2));
  return summary.ok ? 0 : 1;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await main();
  } catch (err) {
    console.error(err);
  }
  app.exit(code);
});
