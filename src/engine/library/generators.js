// Procedural library assets, drawn with the 2D canvas API. Nothing here is
// downloaded or copied: every picture and clip is computed.
//
// An item: { id, group, name, kind: "image" | "video", size?, seconds?, fps?,
//   alpha?, blend?, overlay?, draw(ctx, width, height, t) }
// `t` is the time in seconds for videos and ignored for images. Looping items
// are periodic in `seconds`, so the file can be repeated without a seam.

const TAU = Math.PI * 2;

// Small deterministic random numbers, so a preset renders the same every time.
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const still = (group, id, name, draw, extra = {}) => ({ id, group, name, kind: "image", draw, ...extra });
const loop = (group, id, name, seconds, draw, extra = {}) => ({ id, group, name, kind: "video", seconds, fps: 30, size: 960, draw, ...extra });

function fill(ctx, w, h, style) {
  ctx.fillStyle = style;
  ctx.fillRect(0, 0, w, h);
}

// ------------------------------------------------------------- solid colours

export const SOLID_COLORS = [
  ["#000000", "Black"], ["#ffffff", "White"], ["#808080", "Gray"], ["#e5383b", "Red"], ["#ff7a00", "Orange"],
  ["#ffd60a", "Yellow"], ["#2dc653", "Green"], ["#00b4d8", "Cyan"], ["#2563eb", "Blue"], ["#7c6cff", "Violet"],
  ["#ff4dd2", "Pink"], ["#222831", "Charcoal"],
];

export const solid = (color, name = color) => still("Solid colors", `solid-${color}`, name, (ctx, w, h) => fill(ctx, w, h, color), { size: 1280 });

export const TRANSPARENT = still("Solid colors", "transparent", "Transparent", (ctx, w, h) => ctx.clearRect(0, 0, w, h), { size: 640 });

// ----------------------------------------------------------------- gradients

export function gradient({ from, to, angle = 135, radial = false }, name = "Gradient") {
  const id = `gradient-${radial ? "radial" : angle}-${from}-${to}`;
  return still("Gradients", id, name, (ctx, w, h) => {
    let paint;
    if (radial) {
      paint = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
    } else {
      const rad = ((angle - 90) * Math.PI) / 180;
      const x = Math.cos(rad);
      const y = Math.sin(rad);
      const half = (Math.abs(x) * w + Math.abs(y) * h) / 2;
      paint = ctx.createLinearGradient(w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half);
    }
    paint.addColorStop(0, from);
    paint.addColorStop(1, to);
    fill(ctx, w, h, paint);
  }, { size: 1280 });
}

export const GRADIENTS = [
  ["Sunset", "#ff7a18", "#af002d"], ["Ocean", "#2bc0e4", "#1a2a6c"], ["Violet", "#7c6cff", "#201148"],
  ["Mint", "#a8ff78", "#1d976c"], ["Peach", "#ffd3a5", "#fd6585"], ["Night", "#0f2027", "#2c5364"],
  ["Candy", "#ff9a9e", "#a18cd1"], ["Gold", "#f7e08b", "#8a5a00"],
].map(([name, from, to]) => gradient({ from, to }, name)).concat([
  gradient({ from: "#ffffff", to: "#6b7280", radial: true }, "Studio light"),
  gradient({ from: "#3b2a7a", to: "#05030f", radial: true }, "Spotlight"),
]);

// --------------------------------------------------------------- colour bars

export const COLOR_BARS = [
  still("Test patterns", "bars-75", "Color bars", (ctx, w, h) => {
    const top = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];
    const mid = ["#0000c0", "#131313", "#c000c0", "#131313", "#00c0c0", "#131313", "#c0c0c0"];
    const bar = w / 7;
    top.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(Math.floor(i * bar), 0, Math.ceil(bar), h * 0.67); });
    mid.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(Math.floor(i * bar), h * 0.67, Math.ceil(bar), h * 0.08); });
    const base = ["#002147", "#ffffff", "#32006a", "#131313"];
    base.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect((i * w * 5) / 28, h * 0.75, (w * 5) / 28 + 1, h * 0.25); });
    ctx.fillStyle = "#131313";
    ctx.fillRect((w * 5) / 7, h * 0.75, (w * 2) / 7, h * 0.25);
    ["#090909", "#131313", "#1d1d1d"].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect((w * 5) / 7 + (i * w) / 21, h * 0.75, w / 21 + 1, h * 0.25); });
  }, { size: 1280 }),
  still("Test patterns", "gray-ramp", "Gray steps", (ctx, w, h) => {
    for (let i = 0; i < 11; i += 1) {
      const v = Math.round((i / 10) * 255);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.floor((i * w) / 11), 0, Math.ceil(w / 11), h);
    }
  }, { size: 1280 }),
];

// ------------------------------------------------------------ count leaders

export function countdownNumber(from, t) {
  return Math.max(1, from - Math.floor(t));
}

function leader(from, { id, name, ring, back, ink }) {
  return {
    id, group: "Countdown", name, kind: "video", seconds: from, fps: 30, size: 1280, once: true,
    draw(ctx, w, h, t) {
      const u = Math.min(w, h);
      const part = t - Math.floor(t);
      fill(ctx, w, h, back);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      if (ring) {
        ctx.fillStyle = "rgba(127,127,127,0.35)";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + part * TAU);
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = u * 0.006;
        for (const r of [0.36, 0.29]) { ctx.beginPath(); ctx.arc(0, 0, u * r, 0, TAU); ctx.stroke(); }
        ctx.beginPath();
        ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0);
        ctx.moveTo(0, -h / 2); ctx.lineTo(0, h / 2);
        ctx.stroke();
      }
      const pop = ring ? 1 : 1.35 - 0.35 * Math.min(1, part * 4);
      ctx.globalAlpha = ring ? 1 : 1 - Math.max(0, part - 0.75) * 4;
      ctx.scale(pop, pop);
      ctx.fillStyle = ink;
      ctx.font = `700 ${Math.round(u * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(countdownNumber(from, t)), 0, u * 0.02);
      ctx.restore();
    },
  };
}

export const COUNTDOWNS = [
  leader(3, { id: "count-3-film", name: "Film leader 3-1", ring: true, back: "#2a2a2a", ink: "#f2f2f2" }),
  leader(10, { id: "count-10-film", name: "Film leader 10-1", ring: true, back: "#2a2a2a", ink: "#f2f2f2" }),
  leader(3, { id: "count-3-bold", name: "Bold 3-1", ring: false, back: "#141414", ink: "#ffd60a" }),
  leader(10, { id: "count-10-bold", name: "Bold 10-1", ring: false, back: "#141414", ink: "#ffffff" }),
];

// -------------------------------------------------------------- noise, grain

// Draws random grey (or coloured) cells, new for every frame of the loop.
function noise(ctx, w, h, t, { cell, mean = 128, spread = 127, color = false, seed = 7 }) {
  const cw = Math.ceil(w / cell);
  const ch = Math.ceil(h / cell);
  const image = ctx.createImageData(cw, ch);
  const next = random(seed + Math.round(t * 30) * 7919);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const v = mean + (next() - 0.5) * 2 * spread;
    data[i] = v;
    data[i + 1] = color ? mean + (next() - 0.5) * 2 * spread : v;
    data[i + 2] = color ? mean + (next() - 0.5) * 2 * spread : v;
    data[i + 3] = 255;
  }
  const small = new OffscreenCanvas(cw, ch);
  small.getContext("2d").putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = cell > 1;
  ctx.drawImage(small, 0, 0, cw * cell, ch * cell);
}

export const GRAIN = [
  loop("Noise and grain", "grain-fine", "Fine grain", 2, (ctx, w, h, t) => noise(ctx, w, h, t, { cell: 2, spread: 45 }), { blend: "overlay", overlay: true }),
  loop("Noise and grain", "grain-coarse", "Coarse grain", 2, (ctx, w, h, t) => noise(ctx, w, h, t, { cell: 4, spread: 60 }), { blend: "overlay", overlay: true }),
  loop("Noise and grain", "static-tv", "TV static", 2, (ctx, w, h, t) => noise(ctx, w, h, t, { cell: 3 })),
  loop("Noise and grain", "static-color", "Color noise", 2, (ctx, w, h, t) => noise(ctx, w, h, t, { cell: 4, color: true })),
];

// ---------------------------------------------------- light leaks and bokeh
// Drawn on black and placed with the screen blend, which keeps only the light.

function glow(ctx, x, y, r, rgb, alpha) {
  const paint = ctx.createRadialGradient(x, y, 0, x, y, r);
  paint.addColorStop(0, `rgba(${rgb},${alpha})`);
  paint.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = paint;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function leak(id, name, colors, seed) {
  return loop("Light leaks and bokeh", id, name, 8, (ctx, w, h, t) => {
    fill(ctx, w, h, "#000");
    ctx.globalCompositeOperation = "lighter";
    const next = random(seed);
    const phase = (t / 8) * TAU;
    colors.forEach((rgb, i) => {
      for (let j = 0; j < 2; j += 1) {
        const bx = next();
        const by = next();
        const off = next() * TAU;
        const x = w * (bx + 0.25 * Math.sin(phase + off));
        const y = h * (by + 0.2 * Math.cos(phase + off * 1.7));
        glow(ctx, x, y, w * (0.3 + 0.15 * next()), rgb, 0.35 + 0.25 * Math.sin(phase * (1 + i % 2) + off));
      }
    });
    ctx.globalCompositeOperation = "source-over";
  }, { blend: "screen", overlay: true, size: 640 });
}

function bokeh(id, name, rgbs, count, seed, hex = false) {
  return loop("Light leaks and bokeh", id, name, 8, (ctx, w, h, t) => {
    fill(ctx, w, h, "#000");
    ctx.globalCompositeOperation = "lighter";
    const next = random(seed);
    const phase = t / 8;
    for (let i = 0; i < count; i += 1) {
      const x0 = next();
      const y0 = next();
      const r = h * (0.02 + 0.07 * next());
      const off = next();
      const rgb = rgbs[Math.floor(next() * rgbs.length)];
      // Rises by exactly one screen (plus margins) per loop.
      const y = ((((y0 - phase) % 1) + 1) % 1) * (h + r * 2) - r;
      const x = w * x0 + Math.sin((phase + off) * TAU) * r;
      const alpha = 0.18 + 0.3 * (0.5 + 0.5 * Math.sin((phase * 3 + off) * TAU));
      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      ctx.beginPath();
      if (hex) for (let k = 0; k < 6; k += 1) ctx.lineTo(x + r * Math.cos((k / 6) * TAU), y + r * Math.sin((k / 6) * TAU));
      else ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }, { blend: "screen", overlay: true });
}

export const LIGHTS = [
  leak("leak-warm", "Warm leak", ["255,120,30", "255,60,60"], 11),
  leak("leak-cool", "Cool leak", ["40,130,255", "140,80,255"], 23),
  leak("leak-rose", "Rose leak", ["255,70,160", "255,170,90"], 41),
  bokeh("bokeh-gold", "Gold bokeh", ["255,200,90", "255,160,60"], 45, 5),
  bokeh("bokeh-city", "City bokeh", ["90,180,255", "255,90,200", "255,230,140"], 55, 9),
  bokeh("bokeh-hex", "Hex bokeh", ["160,220,255", "255,255,255"], 30, 17, true),
];

// --------------------------------------------------------- background loops

export const BACKGROUNDS = [
  loop("Backgrounds", "bg-flow", "Color flow", 8, (ctx, w, h, t) => {
    const phase = (t / 8) * TAU;
    fill(ctx, w, h, "#1a1240");
    [["124,108,255", 0], ["0,180,216", 2.1], ["255,77,210", 4.2]].forEach(([rgb, off]) => {
      glow(ctx, w * (0.5 + 0.38 * Math.cos(phase + off)), h * (0.5 + 0.38 * Math.sin(phase + off * 1.3)), w * 0.6, rgb, 0.75);
    });
  }),
  loop("Backgrounds", "bg-waves", "Soft waves", 6, (ctx, w, h, t) => {
    const phase = (t / 6) * TAU;
    fill(ctx, w, h, "#0b132b");
    ["#1c2541", "#3a506b", "#5bc0be", "#6fffe9"].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, h * (0.45 + i * 0.13) + Math.sin((x / w) * TAU * (1 + (i % 2)) + phase * (i % 2 ? -1 : 1) + i) * h * 0.07);
      ctx.lineTo(w, h);
      ctx.fill();
    });
  }),
  loop("Backgrounds", "bg-stars", "Starfield", 8, (ctx, w, h, t) => {
    fill(ctx, w, h, "#02030a");
    const next = random(99);
    const phase = t / 8;
    for (let i = 0; i < 260; i += 1) {
      const angle = next() * TAU;
      const d = (next() + phase * (1 + Math.floor(next() * 2))) % 1;
      const r = d * d * Math.hypot(w, h) * 0.55;
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, d * 1.6).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(w / 2 + Math.cos(angle) * r, h / 2 + Math.sin(angle) * r, 0.5 + d * 2.2, 0, TAU);
      ctx.fill();
    }
  }),
  loop("Backgrounds", "bg-grid", "Neon grid", 4, (ctx, w, h, t) => {
    const phase = (t / 4) % 1;
    fill(ctx, w, h, "#10002b");
    const horizon = h * 0.45;
    glow(ctx, w / 2, horizon, w * 0.4, "255,0,110", 0.6);
    ctx.fillStyle = "#10002b";
    ctx.fillRect(0, horizon, w, h - horizon);
    ctx.strokeStyle = "#c77dff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = -16; i <= 16; i += 1) { ctx.moveTo(w / 2 + i * w * 0.015, horizon); ctx.lineTo(w / 2 + i * w * 0.14, h); }
    for (let i = 0; i < 12; i += 1) {
      const d = ((i + phase * 3) % 12) / 12;
      const y = horizon + d * d * (h - horizon);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }),
];

// Everything the Library tab lists, in order.
export const LIBRARY_GROUPS = [
  { id: "solid", name: "Solid colors", items: [...SOLID_COLORS.map(([c, n]) => solid(c, n)), TRANSPARENT] },
  { id: "gradient", name: "Gradients", items: GRADIENTS },
  { id: "background", name: "Backgrounds", items: BACKGROUNDS },
  { id: "countdown", name: "Countdown", items: COUNTDOWNS },
  { id: "light", name: "Light leaks and bokeh", items: LIGHTS },
  { id: "noise", name: "Noise and grain", items: GRAIN },
  { id: "test", name: "Test patterns", items: COLOR_BARS },
];

// Pixel size of an asset for a canvas: the canvas shape, long side `size`,
// even numbers (required by the video encoders).
export function assetSize(canvas, size = 1280) {
  const long = Math.max(canvas.width, canvas.height);
  const k = Math.min(1, size / long);
  const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(canvas.width), height: even(canvas.height) };
}

// How many output frames show each source frame of an animation: for every
// tick of `fps`, the index of the frame visible then. `durations` in µs.
export function frameTimeline(durations, fps = 30, maxFrames = 900) {
  const step = 1e6 / fps;
  // Browsers treat a delay under 20 ms in a GIF as 100 ms.
  const lengths = durations.map((d) => (d >= 20_000 ? d : 100_000));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out = [];
  let index = 0;
  let end = lengths[0] || 0;
  for (let i = 0; i < Math.min(maxFrames, Math.max(1, Math.round(total / step))); i += 1) {
    const t = i * step + step / 2;
    while (t > end && index < lengths.length - 1) end += lengths[(index += 1)];
    out.push(index);
  }
  return out;
}

// Times a loop of `cycle` seconds must play to last at least `seconds`.
export const repeatsFor = (cycle, seconds = 10) => Math.max(1, Math.min(100, Math.ceil(seconds / Math.max(0.05, cycle) - 1e-6)));

// ------------------------------------------------------------------- frames
// Full-canvas overlays with a transparent middle.

const frame = (id, name, draw) => still("Frames", id, name, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); draw(ctx, w, h, Math.min(w, h)); }, { overlay: true, size: 1920 });

export const FRAMES = [
  frame("frame-letterbox", "Cinema bars", (ctx, w, h) => { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h * 0.11); ctx.fillRect(0, h * 0.89, w, h * 0.11 + 1); }),
  frame("frame-white", "White border", (ctx, w, h, u) => { ctx.strokeStyle = "#fff"; ctx.lineWidth = u * 0.07; ctx.strokeRect(0, 0, w, h); }),
  frame("frame-instant", "Instant photo", (ctx, w, h, u) => { ctx.fillStyle = "#f7f4ec"; ctx.fillRect(0, 0, w, h); ctx.clearRect(u * 0.05, u * 0.05, w - u * 0.1, h - u * 0.23); }),
  frame("frame-rounded", "Rounded corners", (ctx, w, h, u) => { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = "destination-out"; ctx.beginPath(); ctx.roundRect(u * 0.02, u * 0.02, w - u * 0.04, h - u * 0.04, u * 0.08); ctx.fill(); ctx.globalCompositeOperation = "source-over"; }),
  frame("frame-vignette", "Dark edges", (ctx, w, h) => {
    const paint = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
    paint.addColorStop(0, "rgba(0,0,0,0)");
    paint.addColorStop(1, "rgba(0,0,0,0.85)");
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, w, h);
  }),
  frame("frame-viewfinder", "Viewfinder", (ctx, w, h, u) => {
    ctx.strokeStyle = "#fff"; ctx.lineWidth = u * 0.008;
    const m = u * 0.06; const l = u * 0.12;
    ctx.beginPath();
    for (const [x, y, dx, dy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) { ctx.moveTo(x + l * dx, y); ctx.lineTo(x, y); ctx.lineTo(x, y + l * dy); }
    ctx.stroke();
    ctx.fillStyle = "#e5383b"; ctx.beginPath(); ctx.arc(m + u * 0.05, m + u * 0.055, u * 0.016, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = `600 ${Math.round(u * 0.04)}px system-ui, sans-serif`; ctx.textBaseline = "middle"; ctx.fillText("REC", m + u * 0.08, m + u * 0.057);
  }),
];

LIBRARY_GROUPS.splice(LIBRARY_GROUPS.length - 1, 0, { id: "frame", name: "Frames", items: FRAMES });
