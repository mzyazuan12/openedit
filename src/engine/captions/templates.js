// Built-in text templates: layered title designs with editable fields.
//
// Coordinates are pixels on a 1080-pixel canvas, relative to the template's
// centre (the clip position). A coordinate may also be [field, edge, offset]
// with edge left|right|top|bottom|cx|cy of an earlier text layer. A colour
// "@key" refers to template.colors. `anim` is [kind, delaySeconds, seconds]
// with kind fade|left|right|up|down|pop|wipe|grow|type.

const text = (field, size, extra = {}) => ({ type: "text", field, size, x: 0, y: 0, align: "center", bold: true, color: "#ffffff", ...extra });
const rect = (extra) => ({ type: "rect", ...extra });
const around = (field, padX, padY, extra = {}) => ({ type: "rect", around: field, pad: [padX, padY], ...extra });
const circle = (x, y, r, fill, extra = {}) => ({ type: "circle", x, y, r, fill, ...extra });
const shape = (kind, x, y, size, fill, extra = {}) => ({ type: "shape", kind, x, y, size, fill, ...extra });
const field = (key, label, value) => ({ key, label, default: value });

const serif = "Georgia, 'Times New Roman', serif";
const display = "'Avenir Next', 'Helvetica Neue', Arial, sans-serif";
const heavy = "Impact, 'Arial Black', sans-serif";
const mono = "Menlo, 'Courier New', monospace";

const template = (id, name, category, fields, layers, extra = {}) => ({ id, name, category, fields, layers, duration: 3, place: { x: 0, y: 0 }, colors: {}, ...extra });
const LOWER = { x: -0.45, y: 0.62 };

export const TEXT_TEMPLATES = [
  template("clean-title", "Clean title", "Title", [field("title", "Title", "Your title here"), field("sub", "Subtitle", "A short supporting line")], [
    text("title", 104, { y: -30, font: display, anim: ["up", 0, 0.5] }),
    rect({ x: -80, y: 48, w: 160, h: 8, radius: 4, fill: "@accent", anim: ["grow", 0.25, 0.4] }),
    text("sub", 44, { y: 100, bold: false, font: display, anim: ["fade", 0.4, 0.5] }),
  ], { colors: { accent: "#7c6cff" } }),
  template("big-bold", "Big bold", "Title", [field("title", "Title", "BIG NEWS"), field("sub", "Subtitle", "you need to see this")], [
    around("title", 40, 4, { fill: "@accent", anim: ["wipe", 0, 0.35] }),
    text("title", 170, { font: heavy, color: "#111111", case: "upper", anim: ["pop", 0.2, 0.4] }),
    text("sub", 52, { y: ["title", "bottom", 46], case: "upper", charSpacing: 12, stroke: { color: "#000000", thickness: 35 }, anim: ["up", 0.4, 0.4] }),
  ], { colors: { accent: "#ffde00" } }),
  template("split-lines", "Split lines", "Title", [field("title", "Title", "THE JOURNEY")], [
    text("title", 92, { font: display, charSpacing: 8, anim: ["fade", 0.25, 0.6] }),
    rect({ x: ["title", "left", 0], y: ["title", "top", -22], w: ["title", "width", 0], h: 5, fill: "#ffffff", anim: ["grow", 0, 0.5] }),
    rect({ x: ["title", "left", 0], y: ["title", "bottom", 17], w: ["title", "width", 0], h: 5, fill: "#ffffff", anim: ["grow", 0, 0.5] }),
  ]),
  template("framed", "Framed", "Title", [field("title", "Title", "Weekend diary"), field("sub", "Subtitle", "VOLUME ONE")], [
    around("title", 70, 62, { stroke: { color: "#ffffff", width: 5 }, anim: ["pop", 0, 0.5] }),
    text("title", 90, { y: -12, font: serif, italic: true, bold: false, anim: ["fade", 0.3, 0.5] }),
    text("sub", 30, { y: ["title", "bottom", 24], charSpacing: 30, bold: false, anim: ["fade", 0.5, 0.5] }),
  ]),
  template("gradient-head", "Gradient headline", "Title", [field("title", "Title", "Level up")], [
    text("title", 180, { font: heavy, fill: { type: "linear", angle: 90, stops: [[0, "#ffe259"], [0.5, "#ff6a5b"], [1, "#b23cfd"]] }, stroke: { color: "#1a0630", thickness: 40 }, extrude: { color: "#1a0630", depth: 45, angle: 60 }, anim: ["pop", 0, 0.55] }),
  ]),
  template("cinema", "Cinematic", "Title", [field("title", "Title", "AFTER THE STORM"), field("sub", "Subtitle", "a short film")], [
    text("title", 78, { font: serif, bold: false, charSpacing: 34, anim: ["fade", 0, 1.2] }),
    text("sub", 34, { y: ["title", "bottom", 48], font: serif, italic: true, bold: false, charSpacing: 10, color: "#d8c9a8", anim: ["fade", 0.8, 1] }),
  ], { duration: 5 }),
  template("neon-sign", "Neon sign", "Title", [field("title", "Title", "Open late"), field("sub", "Subtitle", "every night")], [
    around("title", 60, 40, { stroke: { color: "@accent", width: 7 }, radius: 28, glow: "@accent", anim: ["fade", 0, 0.3] }),
    text("title", 110, { font: "'Marker Felt', 'Chalkboard SE', cursive", stroke: { color: "@accent", thickness: 25 }, glow: { units: "cc", color: "@accent", intensity: 85, range: 50 }, anim: ["type", 0.2, 0.8] }),
    text("sub", 40, { y: ["title", "bottom", 76], color: "#c9f9ff", glow: { units: "cc", color: "#22d3ff", intensity: 70, range: 45 }, anim: ["fade", 0.9, 0.5] }),
  ], { colors: { accent: "#ff2bd6" } }),
  template("chapter", "Chapter", "Title", [field("number", "Chapter", "CHAPTER 01"), field("title", "Title", "Where it began")], [
    text("number", 34, { y: -62, charSpacing: 30, color: "@accent", anim: ["down", 0, 0.5] }),
    text("title", 96, { y: 22, font: serif, bold: false, anim: ["up", 0.15, 0.55] }),
  ], { colors: { accent: "#ffcc66" } }),
  template("big-number", "Big number", "Title", [field("number", "Number", "01"), field("title", "Title", "Set up your desk")], [
    text("number", 260, { x: -30, align: "right", font: heavy, color: "@accent", anim: ["pop", 0, 0.45] }),
    rect({ x: 0, y: -90, w: 7, h: 180, fill: "#ffffff", anim: ["fade", 0.2, 0.3] }),
    text("title", 62, { x: 40, align: "left", maxWidth: 620, anim: ["right", 0.25, 0.45] }),
  ], { colors: { accent: "#7c6cff" } }),
  template("quote", "Quote", "Title", [field("quote", "Quote", "Make it simple, but significant."), field("author", "Author", "— your name")], [
    text("quote", 66, { font: serif, italic: true, bold: false, maxWidth: 1100, anim: ["fade", 0.15, 0.8] }),
    shape("quote", ["quote", "left", -10], ["quote", "top", -60], 90, "@accent", { anim: ["pop", 0, 0.4] }),
    text("author", 36, { y: ["quote", "bottom", 46], color: "@accent", anim: ["up", 0.6, 0.5] }),
  ], { duration: 4, colors: { accent: "#ffcc66" } }),

  template("name-bar", "Name bar", "Lower third", [field("name", "Name", "Alex Morgan"), field("role", "Role", "Product designer")], [
    around("name", 28, 10, { fill: "@accent", anim: ["wipe", 0, 0.35] }),
    text("name", 58, { align: "left", anim: ["left", 0.15, 0.35] }),
    around("role", 28, 8, { fill: "#ffffff", anim: ["wipe", 0.2, 0.35] }),
    text("role", 34, { x: ["name", "left", 0], y: ["name", "bottom", 36], align: "left", bold: false, color: "#111111", anim: ["left", 0.3, 0.35] }),
  ], { place: LOWER, colors: { accent: "#7c6cff" } }),
  template("side-stripe", "Side stripe", "Lower third", [field("name", "Name", "Sam Rivera"), field("role", "Role", "Field reporter")], [
    text("name", 62, { align: "left", stroke: { color: "#000000", thickness: 25 }, anim: ["left", 0.15, 0.4] }),
    text("role", 36, { x: ["name", "left", 0], y: ["name", "bottom", 30], align: "left", bold: false, stroke: { color: "#000000", thickness: 25 }, anim: ["left", 0.28, 0.4] }),
    rect({ x: ["name", "left", -30], y: ["name", "top", 0], w: 12, h: 118, fill: "@accent", anim: ["down", 0, 0.35] }),
  ], { place: LOWER, colors: { accent: "#ff4d6d" } }),
  template("two-boxes", "Two boxes", "Lower third", [field("name", "Name", "JORDAN LEE"), field("role", "Role", "FOUNDER")], [
    around("name", 24, 12, { fill: "#111111", anim: ["left", 0, 0.4] }),
    text("name", 54, { align: "left", case: "upper", anim: ["fade", 0.25, 0.3] }),
    around("role", 20, 10, { fill: "@accent", anim: ["right", 0.2, 0.4] }),
    text("role", 32, { x: ["name", "left", 56], y: ["name", "bottom", 40], align: "left", color: "#111111", case: "upper", charSpacing: 10, anim: ["fade", 0.45, 0.3] }),
  ], { place: LOWER, colors: { accent: "#ffde00" } }),
  template("glass-card", "Glass card", "Lower third", [field("name", "Name", "Priya Shah"), field("role", "Role", "Chef and author")], [
    rect({ x: ["name", "left", -36], y: ["name", "top", -26], w: 620, h: 170, radius: 26, fill: "#101018b8", stroke: { color: "#ffffff55", width: 2 }, anim: ["up", 0, 0.45] }),
    text("name", 54, { x: -250, align: "left", maxWidth: 560, anim: ["up", 0.1, 0.45] }),
    text("role", 34, { x: ["name", "left", 0], y: ["name", "bottom", 34], align: "left", bold: false, color: "#cfd2ff", maxWidth: 560, anim: ["up", 0.2, 0.45] }),
  ], { place: LOWER }),
  template("underline-name", "Underline name", "Lower third", [field("name", "Name", "Chris Kim"), field("role", "Role", "@chriskim")], [
    text("name", 66, { align: "left", shadow: { units: "cc", color: "#000000", opacity: 0.8, blurriness: 20, distance: 6, angle: -45 }, anim: ["up", 0.1, 0.4] }),
    rect({ x: ["name", "left", 0], y: ["name", "bottom", 8], w: ["name", "width", 0], h: 8, fill: "@accent", anim: ["wipe", 0.3, 0.45] }),
    text("role", 34, { x: ["name", "left", 0], y: ["name", "bottom", 50], align: "left", bold: false, anim: ["fade", 0.55, 0.4] }),
  ], { place: LOWER, colors: { accent: "#2fc4ff" } }),
  template("breaking", "Breaking banner", "Lower third", [field("tag", "Tag", "BREAKING"), field("headline", "Headline", "Something big just happened")], [
    around("tag", 22, 12, { fill: "@accent", anim: ["down", 0, 0.3] }),
    text("tag", 34, { align: "left", case: "upper", anim: ["down", 0.05, 0.3] }),
    around("headline", 22, 14, { fill: "#ffffff", anim: ["wipe", 0.2, 0.45] }),
    text("headline", 50, { x: ["tag", "left", 0], y: ["tag", "bottom", 52], align: "left", color: "#111111", anim: ["fade", 0.45, 0.3] }),
  ], { place: LOWER, colors: { accent: "#e5383b" } }),

  template("subscribe", "Subscribe", "Subscribe", [field("button", "Button", "SUBSCRIBE")], [
    around("button", 90, 26, { fill: "@accent", radius: 60, anim: ["pop", 0, 0.45] }),
    text("button", 58, { x: 30, anim: ["fade", 0.2, 0.25] }),
    shape("bell", ["button", "left", -46], 0, 52, "#ffffff", { anim: ["pop", 0.45, 0.4], swing: true }),
  ], { place: { x: 0, y: 0.6 }, colors: { accent: "#e5383b" } }),
  template("like-subscribe", "Like and subscribe", "Subscribe", [field("like", "Left button", "Like"), field("sub", "Right button", "Subscribe")], [
    around("like", 66, 20, { fill: "#ffffff", radius: 50, anim: ["left", 0, 0.4] }),
    text("like", 48, { x: -60, align: "right", color: "#111111", anim: ["left", 0.05, 0.4] }),
    around("sub", 40, 20, { fill: "@accent", radius: 50, anim: ["right", 0.15, 0.4] }),
    text("sub", 48, { x: 90, align: "left", anim: ["right", 0.2, 0.4] }),
    shape("thumb", ["like", "left", -30], 0, 46, "#111111", { anim: ["pop", 0.5, 0.4] }),
  ], { place: { x: 0, y: 0.62 }, colors: { accent: "#e5383b" } }),
  template("follow", "Follow handle", "Social", [field("handle", "Handle", "@yourhandle"), field("cta", "Call to action", "Follow for more")], [
    circle(["handle", "left", -74], 0, 52, "@accent", { anim: ["pop", 0, 0.4] }),
    shape("plus", ["handle", "left", -74], 0, 46, "#ffffff", { anim: ["pop", 0.3, 0.3] }),
    text("handle", 56, { y: -24, align: "left", x: -150, stroke: { color: "#000000", thickness: 25 }, anim: ["right", 0.15, 0.4] }),
    text("cta", 32, { x: ["handle", "left", 0], y: ["handle", "bottom", 24], align: "left", bold: false, stroke: { color: "#000000", thickness: 25 }, anim: ["right", 0.3, 0.4] }),
  ], { place: { x: 0, y: 0.6 }, colors: { accent: "#ff4d9d" } }),
  template("link-bio", "Link in bio", "Social", [field("title", "Text", "Link in bio")], [
    around("title", 80, 24, { fill: "#ffffff", radius: 56, anim: ["pop", 0, 0.45] }),
    text("title", 52, { x: 26, color: "#111111", anim: ["fade", 0.2, 0.3] }),
    shape("arrow", ["title", "left", -38], 0, 46, "@accent", { anim: ["left", 0.3, 0.35] }),
  ], { place: { x: 0, y: 0.6 }, colors: { accent: "#7c6cff" } }),
  template("location", "Location tag", "Social", [field("place", "Place", "Kyoto, Japan")], [
    around("place", 60, 16, { fill: "#000000aa", radius: 44, anim: ["wipe", 0, 0.4] }),
    text("place", 46, { x: 22, anim: ["fade", 0.25, 0.3] }),
    shape("pin", ["place", "left", -30], 0, 48, "@accent", { anim: ["down", 0.2, 0.35] }),
  ], { place: { x: -0.55, y: -0.7 }, colors: { accent: "#ff5c6c" } }),
  template("date-stamp", "Date stamp", "Social", [field("date", "Date", "DAY 12"), field("note", "Note", "somewhere new")], [
    text("date", 72, { font: mono, color: "@accent", align: "left", anim: ["type", 0, 0.7] }),
    text("note", 36, { x: ["date", "left", 0], y: ["date", "bottom", 30], align: "left", font: mono, bold: false, anim: ["type", 0.7, 0.8] }),
  ], { place: { x: -0.55, y: 0.65 }, colors: { accent: "#ffb020" } }),
  template("bold-caption", "Bold caption", "Caption", [field("line", "Caption", "this changes"), field("key", "Highlight", "EVERYTHING")], [
    text("line", 64, { y: -52, stroke: { color: "#000000", thickness: 50 }, anim: ["pop", 0, 0.25] }),
    text("key", 108, { y: 40, font: heavy, color: "@accent", case: "upper", stroke: { color: "#000000", thickness: 45 }, anim: ["pop", 0.2, 0.3] }),
  ], { place: { x: 0, y: 0.55 }, colors: { accent: "#ffde00" }, duration: 2 }),
  template("boxed-caption", "Boxed caption", "Caption", [field("line", "Line one", "Here is the thing"), field("line2", "Line two", "nobody tells you")], [
    around("line", 20, 8, { fill: "#ffffff", radius: 10, anim: ["grow", 0, 0.3] }),
    text("line", 54, { y: -40, color: "#111111", anim: ["fade", 0.15, 0.25] }),
    around("line2", 20, 8, { fill: "@accent", radius: 10, anim: ["grow", 0.3, 0.3] }),
    text("line2", 54, { y: ["line", "bottom", 46], anim: ["fade", 0.45, 0.25] }),
  ], { place: { x: 0, y: 0.6 }, colors: { accent: "#7c6cff" } }),
  template("speech-caption", "Speech caption", "Caption", [field("line", "Text", "wait, really?")], [
    around("line", 44, 30, { fill: "#ffffff", radius: 48, tail: true, anim: ["pop", 0, 0.4] }),
    text("line", 60, { color: "#111111", maxWidth: 900, anim: ["type", 0.25, 0.6] }),
  ], { place: { x: 0, y: -0.45 } }),
  template("end-card", "End card", "Title", [field("title", "Title", "Thanks for watching"), field("sub", "Subtitle", "see you next week")], [
    rect({ x: -720, y: -200, w: 1440, h: 400, radius: 36, fill: "#0c0c12d9", anim: ["grow", 0, 0.5] }),
    text("title", 96, { y: -36, anim: ["up", 0.3, 0.5] }),
    rect({ x: -90, y: 40, w: 180, h: 6, fill: "@accent", anim: ["grow", 0.5, 0.4] }),
    text("sub", 42, { y: 96, bold: false, color: "#c9c9d6", anim: ["fade", 0.7, 0.5] }),
  ], { duration: 5, colors: { accent: "#7c6cff" } }),
];

export function getTemplate(id) {
  return TEXT_TEMPLATES.find((t) => t.id === id) || null;
}

export function templateDefaults(tpl) {
  return Object.fromEntries(tpl.fields.map((f) => [f.key, f.default]));
}

export function templateText(tpl, fields = {}) {
  return tpl.fields.map((f) => fields[f.key] ?? f.default).join(" ").trim();
}

function edge(box, name) {
  if (name === "left") return box.x;
  if (name === "right") return box.x + box.w;
  if (name === "top") return box.y;
  if (name === "bottom") return box.y + box.h;
  if (name === "width") return box.w;
  if (name === "height") return box.h;
  if (name === "cx") return box.x + box.w / 2;
  return box.y + box.h / 2;
}

// Positions every layer. `measureText(layer, value)` returns { width, height }
// in template pixels. Returns { items, bounds }: items keep layer order.
export function layoutTemplate(tpl, fields, measureText) {
  const boxes = {};
  const resolve = (value, fallback = 0) => {
    if (Array.isArray(value)) {
      const box = boxes[value[0]];
      return box ? edge(box, value[1]) + (value[2] || 0) : fallback;
    }
    return value ?? fallback;
  };
  const placed = new Map();
  for (const layer of tpl.layers) {
    if (layer.type !== "text") continue;
    const value = String(fields?.[layer.field] ?? tpl.fields.find((f) => f.key === layer.field)?.default ?? "");
    const size = measureText(layer, value);
    const x = resolve(layer.x);
    const y = resolve(layer.y);
    const left = layer.align === "left" ? x : layer.align === "right" ? x - size.width : x - size.width / 2;
    const box = { x: left, y: y - size.height / 2, w: size.width, h: size.height };
    boxes[layer.field] = box;
    placed.set(layer, { layer, value, box });
  }
  const items = tpl.layers.map((layer) => {
    if (layer.type === "text") return placed.get(layer);
    let box;
    if (layer.around) {
      const inner = boxes[layer.around] || { x: 0, y: 0, w: 0, h: 0 };
      box = { x: inner.x - layer.pad[0], y: inner.y - layer.pad[1], w: inner.w + layer.pad[0] * 2, h: inner.h + layer.pad[1] * 2 };
    } else if (layer.type === "rect") {
      box = { x: resolve(layer.x), y: resolve(layer.y), w: resolve(layer.w, 10), h: resolve(layer.h, 10) };
    } else {
      const r = layer.type === "circle" ? layer.r : layer.size / 2;
      box = { x: resolve(layer.x) - r, y: resolve(layer.y) - r, w: r * 2, h: r * 2 };
    }
    return { layer, box };
  });
  const bounds = items.reduce(
    (b, { box }) => ({ x0: Math.min(b.x0, box.x), y0: Math.min(b.y0, box.y), x1: Math.max(b.x1, box.x + box.w), y1: Math.max(b.y1, box.y + box.h) }),
    { x0: 0, y0: 0, x1: 0, y1: 0 },
  );
  return { items, bounds };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const outCubic = (p) => 1 - (1 - p) ** 3;
const outBack = (p) => 1 + 3 * (p - 1) ** 3 + 2 * (p - 1) ** 2;

// State of one layer at time t (seconds) of a clip `duration` seconds long.
// The layer leaves by running its entrance backwards at the end.
export function layerState(anim, t, duration) {
  const state = { alpha: 1, dx: 0, dy: 0, scale: 1, scaleX: 1, wipe: 1, reveal: 1 };
  if (!anim) return state;
  const [kind, delay, length] = anim;
  let p = clamp01((t - delay) / Math.max(0.001, length));
  const leaving = duration - t;
  const outLength = Math.min(0.35, length, duration / 3);
  if (leaving < outLength) p = Math.min(p, clamp01(leaving / Math.max(0.001, outLength)));
  if (p >= 1) return state;
  const e = outCubic(p);
  if (kind === "fade") state.alpha = p;
  else if (kind === "left") Object.assign(state, { dx: -90 * (1 - e), alpha: e });
  else if (kind === "right") Object.assign(state, { dx: 90 * (1 - e), alpha: e });
  else if (kind === "up") Object.assign(state, { dy: 60 * (1 - e), alpha: e });
  else if (kind === "down") Object.assign(state, { dy: -60 * (1 - e), alpha: e });
  else if (kind === "pop") Object.assign(state, { scale: p <= 0 ? 0 : Math.max(0, outBack(p)), alpha: clamp01(p * 3) });
  else if (kind === "wipe") Object.assign(state, { wipe: e, alpha: p > 0 ? 1 : 0 });
  else if (kind === "grow") Object.assign(state, { scaleX: e, alpha: clamp01(p * 3) });
  else if (kind === "type") Object.assign(state, { reveal: p, alpha: p > 0 ? 1 : 0 });
  return state;
}
