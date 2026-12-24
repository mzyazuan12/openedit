// Real-GPU check of the colour, mask, key, retouch, motion-blur and background
// passes as the compositor runs them.
//
//   npx electron test/effects-color-gpu-check.cjs
//
// Opens a hidden window, loads the engine modules, renders small synthetic
// projects with the real Compositor and checks the pixels. Prints a JSON
// summary and exits non-zero on any failure.

const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { pathToFileURL } = require("node:url");

app.commandLine.appendSwitch("ignore-gpu-blocklist");

async function pageMain(base) {
  const [{ Compositor }, registry, project_, ops, { resolveFrame }, analysis] = await Promise.all(
    ["compositor.js", "effects/index.js", "project.js", "ops.js", "resolve.js", "effects/color/_analysis.js"].map((f) => import(base + f)),
  );
  const { createProject, createMaterial, DEFAULT_ADJUST } = project_;
  const W = 160;
  const H = 90;
  const US = 1e6;

  const makeCanvas = (w, h, fn) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    const data = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = fn(x, y);
        data.data.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4);
      }
    ctx.putImageData(data, 0, 0);
    return canvas;
  };
  const noise = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  // Colour patches on top, a grey ramp in the middle, noisy skin and noisy blue below.
  const PATCHES = [[220, 40, 40], [230, 140, 40], [230, 230, 40], [40, 200, 40], [40, 200, 200], [40, 90, 220], [140, 60, 220], [220, 40, 200]];
  const chart = makeCanvas(W, H, (x, y) => {
    if (y < 30) return PATCHES[Math.floor((x / W) * 8)];
    if (y < 60) {
      const v = Math.round((x / (W - 1)) * 255);
      return [v, v, v];
    }
    const n = Math.round((noise(x, y) - 0.5) * 36);
    return x < W / 2 ? [200 + n, 150 + n, 125 + n] : [80 + n, 110 + n, 170 + n];
  });
  const green = makeCanvas(W, H, (x, y) => (x > 50 && x < 110 && y > 20 && y < 70 ? [200, 90, 80] : [0, 177, 64]));
  const flat = makeCanvas(W, H, (x, y) => {
    const v = 80 + Math.round((x / W) * 80) + (y % 7);
    return [v + 18, v, v - 10];
  });
  const texture = (shift) => makeCanvas(W, H, (x, y) => {
    const v = Math.round(128 + 90 * Math.sin((x - shift) / 5) * Math.cos(y / 9));
    return [v, v, v];
  });
  const moving = [texture(0), texture(3)];

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const compositor = new Compositor(canvas, { registry, preserveDrawingBuffer: true });

  const elements = new Map();
  const sources = { elementFor: (layer) => elements.get(layer.material.id)?.(layer), image: () => chart, images: new Map() };

  function makeProject(image, kind = "image") {
    let project = createProject({ fps: 30 });
    project.canvas = { ...project.canvas, width: W, height: H };
    const material = createMaterial(kind, { width: W, height: H, duration: 4 * US, path: "x" });
    project = ops.addMaterial(project, material);
    const added = ops.addClip(project, material.id, { duration: 4 * US });
    elements.set(material.id, typeof image === "function" ? image : () => image);
    return { project: added.project, id: added.segmentId, material };
  }
  const segmentOf = (p, id) => p.tracks.flatMap((t) => t.segments).find((s) => s.id === id);

  function draw(project, time = 0) {
    const frame = resolveFrame(project, time, { getAnimation: (k, i) => registry.getEffect("animation", i) });
    const target = compositor.render(frame, sources, project, { keep: true });
    const pixels = compositor.gl.read(target);
    compositor.gl.release(target);
    return pixels;
  }
  function render(patch = {}, image = chart, { materials = {}, time = 0 } = {}) {
    const { project, id } = makeProject(image);
    Object.assign(project.materials, materials);
    Object.assign(segmentOf(project, id), patch);
    return draw(project, time);
  }
  const adjust = (values) => ({ adjust: { ...DEFAULT_ADJUST, ...values } });
  const px = (p, x, y) => {
    const o = (y * W + x) * 4;
    return [p[o], p[o + 1], p[o + 2]];
  };
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const patch = (p, i) => px(p, Math.floor(((i + 0.5) * W) / 8), 15);
  const maxDiff = (a, b) => a.reduce((m, v, i) => (i % 4 === 3 ? m : Math.max(m, Math.abs(v - b[i]))), 0);
  const region = (p, x0, x1, y0, y1, f) => {
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, n++) sum += f(px(p, x, y), x, y);
    return sum / n;
  };
  const roughness = (p, x0, x1) => region(p, x0, x1, 66, 86, (c, x, y) => Math.abs(luma(c) - luma(px(p, x + 1, y))));

  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: Boolean(ok), info });
  const src = render();

  // ---- identity and plan ----
  check("default clip is the source", maxDiff(src, render(adjust({}))) <= 1);
  const zeroGroups = { curves: { all: [0, 0, 0.3, 0.3, 0.6, 0.6, 1, 1] }, hsl: { red: { h: 0, s: 0, l: 0 } }, wheels: { primary: {}, log: {} } };
  check("zero groups change nothing", maxDiff(src, render(adjust(zeroGroups))) <= 1);
  const gl = compositor.gl;
  const through = (category, id, params, textures, extra) => {
    const tex = compositor.sourceTexture("through", chart);
    let t = gl.acquire(W, H);
    gl.pass(gl.program("duplicate-test", `#version 300 es\nprecision highp float;\nin vec2 v_uv; out vec4 outColor; uniform sampler2D u_src; void main(){ outColor = texture(u_src, v_uv); }`), { target: t, textures: { u_src: tex } });
    t = compositor.applyEffect(category, id, t, params, {}, textures, extra);
    const out = gl.read(t);
    gl.release(t);
    return out;
  };
  const math = await import(base + "effects/color/_math.js");
  const idCurves = compositor.dataTexture("id-curves", () => math.curvesTexture({}));
  check("identity curves shader", maxDiff(src, through("color", "curves", {}, { u_curves: idCurves })) <= 1);
  const idHsl = compositor.dataTexture("id-hsl", () => math.hslTexture({}));
  check("identity HSL shader", maxDiff(src, through("color", "hsl", {}, { u_hsl: idHsl })) <= 1);
  check("identity primary wheels shader", maxDiff(src, through("color", "wheels", { intensity: 100 }, {}, math.primaryUniforms({}))) <= 1);
  const idLog = maxDiff(src, through("color", "logwheels", { intensity: 100 }, {}, math.logUniforms({})));
  check("identity log wheels shader", idLog <= 1, idLog);

  // ---- basic ----
  const warm = region(render(adjust({ temperature: 60 })), 0, W, 30, 60, (c) => c[0] - c[2]);
  const cool = region(render(adjust({ temperature: -60 })), 0, W, 30, 60, (c) => c[0] - c[2]);
  check("temp + is warmer, - is cooler", warm > 10 && cool < -10, [warm, cool]);
  const magenta = region(render(adjust({ tint: 80 })), 40, 120, 30, 60, (c) => (c[0] + c[2]) / 2 - c[1]);
  const greenish = region(render(adjust({ tint: -80 })), 40, 120, 30, 60, (c) => (c[0] + c[2]) / 2 - c[1]);
  check("tint + is magenta, - is green", magenta > 3 && greenish < -3, [magenta, greenish]);
  const ramp = (p) => region(p, 20, 140, 30, 60, luma);
  for (const [key, up] of [["brightness", true], ["highlights", true], ["shadows", true], ["whites", true], ["blacks", true], ["lightSensation", true]]) {
    const hi = ramp(render(adjust({ [key]: 60 })));
    const lo = ramp(render(adjust({ [key]: -60 })));
    check(`${key} brightens and darkens`, up && hi > ramp(src) + 1 && lo < ramp(src) - 1, [lo, ramp(src), hi]);
  }
  const contrast = render(adjust({ contrast: 80 }));
  check("contrast spreads the ramp", px(contrast, 30, 45)[0] < px(src, 30, 45)[0] && px(contrast, 130, 45)[0] > px(src, 130, 45)[0]);
  const grey = patch(render(adjust({ saturation: -100 })), 0);
  check("saturation -100 is grey", Math.max(...grey) - Math.min(...grey) <= 2, grey);
  const faded = render(adjust({ fade: 100 }));
  check("fade lifts black and dims white", px(faded, 0, 45)[0] > 50 && px(faded, W - 1, 45)[0] < 235, [px(faded, 0, 45)[0], px(faded, W - 1, 45)[0]]);
  check("vignette darkens corners", luma(px(render(adjust({ vignette: 100 })), 0, 0)) < 20);
  check("negative vignette whitens corners", luma(px(render(adjust({ vignette: -100 })), 0, 89)) > 235);
  check("sharpen adds edge detail", roughness(render(adjust({ sharpen: 100 })), 2, 70) > roughness(src, 2, 70) * 1.1);
  check("clarity changes local contrast", maxDiff(src, render(adjust({ clarity: 100 }))) > 4);
  check("grain changes pixels", maxDiff(src, render(adjust({ grain: 100 }))) > 10);
  check("group switch turns Basic off", maxDiff(src, render(adjust({ brightness: 80, off: { basic: true } }))) <= 1);

  // ---- curves, wheels, HSL ----
  const lifted = render(adjust({ curves: { all: math.curveFromAnchors([[0, 0], [0.5, 0.75], [1, 1]]) } }));
  check("All curve lifts midtones", px(lifted, 80, 45)[0] > px(src, 80, 45)[0] + 40, [px(src, 80, 45), px(lifted, 80, 45)]);
  const redCurve = render(adjust({ curves: { red: math.curveFromAnchors([[0, 0], [0.5, 0.8], [1, 1]]) } }));
  const rc = px(redCurve, 80, 45);
  check("Red curve shifts colour and keeps luma", rc[0] - rc[2] > 30 && Math.abs(luma(rc) - luma(px(src, 80, 45))) < 4, rc);
  for (const wheel of ["lift", "gamma", "gain", "offset"]) {
    const up = ramp(render(adjust({ wheels: { primary: { [wheel]: { y: 0.4 } } } })));
    check(`primary ${wheel} brightness`, up > ramp(src) + 2, [ramp(src), up]);
  }
  const tinted = px(render(adjust({ wheels: { primary: { offset: { r: 0.2 } } } })), 80, 45);
  check("offset red tints", tinted[0] > tinted[1], tinted);
  const sat = patch(render(adjust({ wheels: { primary: { offset: { s: -1 } } } })), 5);
  check("offset saturation -1 is grey", Math.max(...sat) - Math.min(...sat) <= 3, sat);
  const shadowed = render(adjust({ wheels: { log: { shadows: { y: 0.5 } } } }));
  check("log shadows move only the dark end", px(shadowed, 8, 45)[0] > px(src, 8, 45)[0] + 20 && Math.abs(px(shadowed, 140, 45)[0] - px(src, 140, 45)[0]) <= 2);
  const highs = render(adjust({ wheels: { log: { highlights: { y: 0.4 } } } }));
  check("log highlights move only the bright end", Math.abs(px(highs, 30, 45)[0] - px(src, 30, 45)[0]) <= 2 && px(highs, 130, 45)[0] > px(src, 130, 45)[0] + 10);
  const mids = render(adjust({ wheels: { log: { midtones: { y: 0.6 } } } }));
  check("log midtones move the middle only", px(mids, 70, 45)[0] > px(src, 70, 45)[0] + 8 && Math.abs(px(mids, 10, 45)[0] - px(src, 10, 45)[0]) <= 2 && Math.abs(px(mids, 150, 45)[0] - px(src, 150, 45)[0]) <= 2);
  const hsl = render(adjust({ hsl: { red: { h: 0, s: -100, l: 0 } } }));
  const redPatch = patch(hsl, 0);
  check("HSL red saturation only touches red", Math.max(...redPatch) - Math.min(...redPatch) <= 4 && maxDiff(Uint8Array.from([...patch(hsl, 3), 255]), Uint8Array.from([...patch(src, 3), 255])) <= 1, [redPatch, patch(hsl, 3)]);
  const shifted = patch(render(adjust({ hsl: { green: { h: 100, s: 0, l: 0 } } })), 3);
  check("HSL green hue shift", shifted[2] > patch(src, 3)[2] + 40, shifted);
  check("HSL lightness leaves greys alone", Math.abs(px(render(adjust({ hsl: { red: { l: 100 } } })), 80, 45)[0] - px(src, 80, 45)[0]) <= 1);
  const picked = patch(render(adjust({ hsl: { picks: [{ color: "#285adc", h: 0, s: -100, l: 0 }] } })), 5);
  check("HSL picked colour", Math.max(...picked) - Math.min(...picked) <= 10, picked);

  // ---- dehaze, LUT, auto, match, correction ----
  check("dehaze changes", maxDiff(render({}, flat), render(adjust({ dehaze: 80 }), flat)) > 8);
  check("backlight lifts shadows", luma(px(render(adjust({ backlight: 100 })), 20, 45)) > luma(px(src, 20, 45)) + 10);
  const inverse = ["LUT_3D_SIZE 2"];
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) inverse.push(`${1 - r} ${1 - g} ${1 - b}`);
  const lutMaterials = { lutA: { id: "lutA", kind: "lut", lut: inverse.join("\n") } };
  const inverted = render(adjust({ lut: { materialId: "lutA", intensity: 100 } }), chart, { materials: lutMaterials });
  check("clip LUT inverts", Math.abs(px(inverted, 0, 45)[0] - 255) <= 2);
  const protectedSkin = render(adjust({ lut: { materialId: "lutA", intensity: 100, protectSkin: true } }), chart, { materials: lutMaterials });
  check("protect skin weakens the LUT on skin only", px(protectedSkin, 40, 75)[0] > px(inverted, 40, 75)[0] + 40 && Math.abs(px(protectedSkin, 120, 75)[0] - px(inverted, 120, 75)[0]) <= 6, [px(inverted, 40, 75), px(protectedSkin, 40, 75)]);
  const d3 = ["0 1023"];
  for (let r = 0; r < 2; r++) for (let g = 0; g < 2; g++) for (let b = 0; b < 2; b++) d3.push(`${r * 4095} ${g * 4095} ${b * 4095}`);
  const identity3dl = render(adjust({ lut: { materialId: "l3", intensity: 100 } }), chart, { materials: { l3: { id: "l3", kind: "lut", lut: d3.join("\n") } } });
  check("identity .3dl", maxDiff(src, identity3dl) <= 1);
  const flatData = flat.getContext("2d").getImageData(0, 0, W, H).data;
  const flatOut = render({}, flat);
  const spread = (p) => px(p, W - 3, 45)[1] - px(p, 2, 45)[1];
  const auto = analysis.autoLevels(flatData);
  const autoOut = render(adjust({ auto: { on: true, intensity: 100, ...auto } }), flat);
  check("auto adjust stretches a flat frame", spread(autoOut) > spread(flatOut) + 30, [spread(flatOut), spread(autoOut)]);
  const chartData = chart.getContext("2d").getImageData(0, 0, W, H).data;
  const matched = render(adjust({ match: { on: true, intensity: 100, source: analysis.labStats(flatData), target: analysis.labStats(chartData) } }), flat);
  check("color match moves the statistics", maxDiff(flatOut, matched) > 20);
  const same = render(adjust({ match: { on: true, intensity: 100, source: analysis.labStats(flatData), target: analysis.labStats(flatData) } }), flat);
  check("color match to itself is identity", maxDiff(flatOut, same) <= 2, maxDiff(flatOut, same));
  const fixed = render(adjust({ correct: { on: true, intensity: 80, values: analysis.autoCorrection(flatData) } }), flat);
  const cast = (p) => region(p, 0, W, 0, H, (c) => (c[0] - c[2]) / Math.max(1, c[0] + c[2]));
  check("color correction reduces a warm cast", cast(fixed) < cast(flatOut) * 0.85, [cast(flatOut), cast(fixed)]);

  // ---- adjustment mask and masks ----
  const circle = { id: "circle", center: [0.5, 0.5], size: [0.3, 0.533], rotation: 0, feather: 0, invert: false };
  const masked = render(adjust({ saturation: -100, mask: circle }), green);
  check("adjust mask applies inside only", Math.abs(px(masked, 80, 45)[0] - px(masked, 80, 45)[1]) <= 2 && maxDiff(Uint8Array.from([...px(masked, 5, 5), 255]), Uint8Array.from([0, 177, 64, 255])) <= 1);
  const lum = (p, x, y) => luma(px(p, x, y));
  const white = makeCanvas(W, H, () => [255, 255, 255]);
  const path = [];
  for (const [x, y] of [[0.5, 0.1], [0.9, 0.9], [0.1, 0.9]]) path.push(x, y, x, y, x, y);
  const pen = { id: "pen", center: [0.5, 0.5], size: [1, 1], rotation: 0, feather: 0, path, closed: true };
  const penned = render({ mask: pen }, white);
  check("pen mask", lum(penned, 80, 60) > 250 && lum(penned, 8, 8) < 5, [lum(penned, 80, 60), lum(penned, 8, 8)]);
  check("open pen path does not mask", lum(render({ mask: { ...pen, closed: false } }, white), 8, 8) > 250);
  check("pen mask inverted", lum(render({ mask: { ...pen, invert: true } }, white), 8, 8) > 250);
  const feathered = render({ mask: { ...pen, feather: 80 } }, white);
  check("pen mask feather", lum(feathered, 80, 80) > 20 && lum(feathered, 80, 80) < 235, lum(feathered, 80, 80));
  check("pen mask expansion", lum(render({ mask: { ...pen, expansion: 50 } }, white), 40, 45) > 200 && lum(penned, 40, 45) < 40);
  const brush = { id: "brush", center: [0.5, 0.5], size: [1, 1], rotation: 0, feather: 0, strokes: [{ erase: false, size: 0.3, pts: [0.2, 0.5, 0.8, 0.5] }, { erase: true, size: 0.3, pts: [0.5, 0.5] }] };
  const brushed = render({ mask: brush }, white);
  check("brush mask paints and erases", lum(brushed, 40, 45) > 250 && lum(brushed, 80, 45) < 5 && lum(brushed, 40, 5) < 5);
  const text = { id: "text", center: [0.5, 0.5], size: [1, 1], rotation: 0, feather: 0, zoom: 300, text: { content: "MMM" } };
  const worded = render({ mask: text }, white);
  const lit = region(worded, 0, W, 0, H, (c) => (c[0] > 128 ? 1 : 0));
  check("text mask", lit > 0.05 && lit < 0.7 && lum(worded, 1, 1) < 5, lit);

  // ---- chroma key, retouch ----
  const keyed = render({ chroma: { color: "#00b140", intensity: 45, shadow: 0, feather: 0, spill: 0 } }, green);
  check("chroma removes green", lum(keyed, 5, 5) < 3 && px(keyed, 80, 45)[0] > 180, [px(keyed, 5, 5), px(keyed, 80, 45)]);
  const soft = render({ chroma: { color: "#00b140", intensity: 45, shadow: 0, feather: 100, spill: 0 } }, makeCanvas(320, 180, (x) => (x < 160 ? [0, 177, 64] : [200, 90, 80])));
  const steps = Array.from({ length: 20 }, (_, i) => px(soft, 70 + i, 45)[0]).filter((v) => v > 15 && v < 185);
  check("chroma feather edge renders", px(soft, 5, 45)[0] < 3 && px(soft, 150, 45)[0] > 180, steps);
  const smooth = render({ retouch: { smooth: 100 } });
  check("smoothing softens skin", roughness(smooth, 2, 70) < roughness(src, 2, 70) * 0.5, [roughness(src, 2, 70), roughness(smooth, 2, 70)]);
  check("smoothing leaves non-skin alone", roughness(smooth, 90, 158) > roughness(src, 90, 158) * 0.95);
  check("smoothing everything when asked", roughness(render({ retouch: { smooth: 100, skinOnly: false } }), 90, 158) < roughness(src, 90, 158) * 0.6);
  check("brighten lifts skin", lum(render({ retouch: { whiten: 100 } }), 40, 75) > lum(src, 40, 75) + 10);
  check("retouch at zero is identity", maxDiff(src, render({ retouch: { smooth: 0, whiten: 0, sharpen: 0, tone: 0 } })) <= 1);

  // ---- motion blur ----
  {
    const { project, id } = makeProject(white);
    const seg = segmentOf(project, id);
    seg.transform = { ...seg.transform, scale: 0.3 };
    seg.keyframes = { "transform.x": [{ t: 0, v: -0.8 }, { t: US, v: 0.8 }] };
    const sharp = draw(project, US / 2);
    seg.motionBlur = { on: true, blur: 100, blend: 100, direction: "both", speed: 2 };
    const blurred = draw(project, US / 2);
    const partial = (p) => region(p, 0, W, 45, 46, (c) => (c[0] > 15 && c[0] < 240 ? 1 : 0));
    check("movement motion blur smears edges", partial(blurred) > partial(sharp) + 0.03, [partial(sharp), partial(blurred)]);
    seg.keyframes = {};
    const still = draw(project, US / 2);
    seg.motionBlur = null;
    check("no movement, no blur", maxDiff(still, draw(project, US / 2)) <= 1);
  }
  {
    const { project, id } = makeProject((layer) => moving[layer.sourceTime > 0 ? 1 : 0], "video");
    const seg = segmentOf(project, id);
    seg.motionBlur = { on: true, blur: 100, blend: 100, direction: "both", speed: 1 };
    draw(project, 0);
    const second = draw(project, 33_333);
    seg.motionBlur = null;
    const plain = draw(project, 33_333);
    check("video motion blur follows frame motion", maxDiff(second, plain) > 8, maxDiff(second, plain));
  }

  // ---- blend and background ----
  const soften = render({ blend: "soft-light" }, chart);
  check("blend mode renders", soften.length === src.length);
  const small = { transform: { x: 0, y: 0, scale: 0.4, scaleX: 1, scaleY: 1, rotation: 0 } };
  const dots = render({ ...small, background: { type: "pattern", pattern: "dots" } });
  check("pattern background", luma(px(dots, 2, 45)) > 5);
  check("image background", maxDiff(Uint8Array.from([...px(render({ ...small, background: { type: "image", image: "/x.png" } }), 5, 5), 255]), Uint8Array.from([...px(src, 5, 5), 255])) < 40);
  check("blur background", lum(render({ ...small, background: { type: "blur", blur: 75 } }), 3, 45) > 5);
  check("colour background", px(render({ ...small, background: { type: "color", color: "#ff0000" } }), 3, 3)[0] === 255);

  // ---- adjustment layer on a track ----
  {
    let { project } = makeProject(chart);
    const material = createMaterial("adjust", { name: "Adjust" });
    project = ops.addMaterial(project, material);
    const added = ops.addClip(project, material.id, { at: 0, duration: 4 * US });
    const seg = segmentOf(added.project, added.segmentId);
    seg.adjust = { ...DEFAULT_ADJUST, saturation: -100 };
    const flatGrey = patch(draw(added.project), 0);
    check("adjustment layer", Math.max(...flatGrey) - Math.min(...flatGrey) <= 2);
    seg.adjust = { ...seg.adjust, mask: { id: "linear", center: [0.5, 0.5], size: [1, 1], rotation: 0 } };
    const half = draw(added.project);
    check("adjustment layer mask", Math.max(...patch(half, 0)) - Math.min(...patch(half, 0)) > 100);
  }

  check("no GL error", compositor.gl.gl.getError() === 0);
  return { results, failed: [...compositor.failed] };
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openedit-gpu-"));
  const page = path.join(dir, "page.html");
  const base = pathToFileURL(path.join(__dirname, "../src/engine/")).href;
  fs.writeFileSync(page, "<!doctype html><meta charset=utf-8><body></body>");
  const win = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { backgroundThrottling: false, webSecurity: false } });
  await win.loadFile(page);
  const result = await win.webContents.executeJavaScript(`(${pageMain.toString()})(${JSON.stringify(base)}).catch((e) => ({ fatal: String(e && e.stack || e) }))`);
  fs.rmSync(dir, { recursive: true, force: true });
  if (result.fatal) {
    console.log(JSON.stringify({ ok: false, fatal: result.fatal }, null, 2));
    return 1;
  }
  const failures = result.results.filter((r) => !r.ok);
  const ok = !failures.length && !result.failed.length;
  console.log(JSON.stringify({ ok, tests: result.results.length, failures, brokenPrograms: result.failed }, null, 2));
  return ok ? 0 : 1;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await main();
  } catch (error) {
    console.error(error);
  }
  app.exit(code);
});
