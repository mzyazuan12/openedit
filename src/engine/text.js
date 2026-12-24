// Text, caption, template and sticker rendering to a 2D canvas that the
// compositor uploads as a texture. Sizes are in project pixels; `scale`
// converts to preview pixels so text stays sharp at any preview size.
//
// Text material: { text, style, sub?, keywords?, template? } where style is
//   font, size (px on a canvas whose short side is 1080), color, bold, italic,
//   underline, align (left|center|right), vertical, valign (top|middle|bottom),
//   case (none|upper|lower|title), charSpacing and lineSpacing (inspector
//   units; the older letterSpacing px / lineHeight multiple still work),
//   fill { type: linear|radial, angle, stops }, stroke { color, thickness } or
//   { color, width px }, strokes [outer strokes], extrude { color, depth, angle },
//   innerHighlight { color, opacity }, shadow, glow, background,
//   bubble { id, color?, textColor? }, curve { shape: arc|wave, angle },
//   sub { size (ratio), color }, highlight (spoken word colour),
//   keywordColor, maxWidth (fraction of canvas), maxChars, box { w, h } with
//   autoFit (shrink to fit).
// Segment: words [{ start, end, text }], captionAnim { id, color },
//   textAnim { in, out, loop } (see captions/animations.js).

import { arcLayout, applyCase, fitSize, graphemes, normalizeWord, tokenize, verticalLayout, waveLayout, wrapText } from "./captions/layout.js";
import { KEYWORD_COLOR, charSpacingPx, lineAdvancePx, strokePx } from "./captions/units.js";
import { activeTextAnimations, unitTransform, wordStates } from "./captions/animations.js";
import { getBubble } from "./captions/bubbles.js";
import { getTemplate, layerState, layoutTemplate, templateDefaults } from "./captions/templates.js";

export const DEFAULT_TEXT_STYLE = Object.freeze({
  font: "Inter, -apple-system, Helvetica Neue, Arial, sans-serif",
  size: 64,
  color: "#ffffff",
  bold: false,
  italic: false,
  underline: false,
  align: "center",
  letterSpacing: 0,
  lineHeight: 1.2,
  case: "none",
  stroke: null,
  shadow: null,
  background: null,
  glow: null,
  highlight: null,
  maxWidth: 0.9,
});

const MAX_SIDE = 4096;
const CACHE_PIXELS = 32_000_000;
const cache = new Map();
let cachedPixels = 0;

let createCanvas = () => document.createElement("canvas");
// Tests (and workers) can supply their own canvas implementation.
export function setCanvasFactory(factory) {
  createCanvas = factory;
  clearTextCache();
}

export function clearTextCache() {
  cache.clear();
  cachedPixels = 0;
  measureContext = null;
}

function remember(key, result) {
  cache.set(key, result);
  cachedPixels += result.canvas.width * result.canvas.height;
  while ((cachedPixels > CACHE_PIXELS || cache.size > 300) && cache.size > 1) {
    const [oldest, value] = cache.entries().next().value;
    cache.delete(oldest);
    cachedPixels -= value.canvas.width * value.canvas.height;
  }
  return result;
}

// "#rgb", "#rrggbb", "#rrggbbaa" or a keyframed [r, g, b] (0..1) -> CSS.
export function colorCss(value, alpha = 1) {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 1;
  if (Array.isArray(value)) [r, g, b] = value.map((v) => Math.round(v * 255));
  else {
    let hex = String(value || "#000").replace("#", "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    if (hex.length === 8) a = parseInt(hex.slice(6), 16) / 255;
    const n = parseInt(hex.slice(0, 6).padEnd(6, "0"), 16) || 0;
    r = (n >> 16) & 255;
    g = (n >> 8) & 255;
    b = n & 255;
  }
  return `rgba(${r},${g},${b},${Math.round(a * alpha * 1000) / 1000})`;
}

const alphaOf = (value) => (typeof value === "string" && value.length === 9 ? parseInt(value.slice(7), 16) / 255 : 1);

function luminance(value) {
  const m = colorCss(value).match(/\d+/g);
  return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
}

export function fontString(style, px) {
  return `${style.italic ? "italic " : ""}${style.bold ? "700" : "400"} ${px}px ${style.font}`;
}

let measureContext = null;
function measurer(font) {
  measureContext ||= createCanvas().getContext("2d");
  const ctx = measureContext;
  return (text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

function setSpacing(ctx, value) {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${value}px`;
}

// ---------------------------------------------------------------- layout

// Lays one text block out around its own centre. Returns glyph runs (words,
// or single characters when `perChar`) with centre positions.
export function layoutBlock({ style, text, sub = "", words = null, px, scale = 1, maxWidth = Infinity, perChar = false }) {
  const spacing = style.charSpacing != null ? charSpacingPx(style.charSpacing, px) : (style.letterSpacing || 0) * scale;
  const advanceOf = (size) => (style.lineSpacing != null ? lineAdvancePx(style.lineSpacing, size) : size * (style.lineHeight || 1.2));
  const curve = style.curve && style.curve.angle ? style.curve : null;
  const groups = [{ text: applyCase(text, style.case), px, words, sub: false }];
  if (sub) {
    const ratio = style.sub?.size ?? 0.7;
    groups.push({ text: applyCase(sub, style.case), px: px * ratio, words: null, sub: true });
  }

  if (style.vertical) {
    const advance = px * 1.05 + spacing;
    const columnWidth = advanceOf(px);
    const value = sub ? `${groups[0].text}\n${groups[1].text}` : groups[0].text;
    const column = verticalLayout(value, { advance, columnWidth, valign: style.valign || "top" });
    const measure = measurer(fontString(style, px));
    const tokens = tokenize(value, words);
    const glyphs = column.glyphs.map((g, i) => {
      // Character offsets count newlines, matching verticalLayout's indices.
      const offset = graphemes(value).slice(0, g.index).join("").length;
      const token = tokens.find((t) => offset >= t.start && offset < t.start + t.text.length);
      return { text: g.text, cx: g.x, cy: g.y, w: measure(g.text), px, rot: 0, word: token?.word ?? -1, line: g.column, order: i, sub: false, space: !g.text.trim() };
    }).filter((g) => !g.space);
    return { glyphs, lines: [], width: column.width, height: column.height, spacing: 0, vertical: true };
  }

  const wrapped = groups.map((group) => {
    const measure = measurer(fontString(style, group.px));
    const lines = wrapText(group.text || " ", { measure, maxWidth: curve ? Infinity : maxWidth, maxChars: style.maxChars || 0, spacing, words: group.words });
    return { ...group, measure, lines };
  });
  const width = Math.max(1, ...wrapped.flatMap((g) => g.lines.map((l) => l.width)));
  const height = wrapped.reduce((n, g) => n + g.lines.length * advanceOf(g.px), 0);
  const align = style.align || "center";

  const glyphs = [];
  const lines = [];
  let top = -height / 2;
  let wordBase = 0;
  for (const group of wrapped) {
    const advance = advanceOf(group.px);
    let highest = -1;
    for (const line of group.lines) {
      const lineIndex = lines.length;
      const x0 = align === "left" ? -width / 2 : align === "right" ? width / 2 - line.width : -line.width / 2;
      const cy = top + advance / 2;
      top += advance;
      lines.push({ x0, width: line.width, cy, px: group.px, sub: group.sub });
      let prefix = "";
      const first = glyphs.length;
      for (const token of line.tokens) {
        if (token.space) {
          prefix += token.text;
          continue;
        }
        const word = group.sub ? -1 : token.word + wordBase;
        highest = Math.max(highest, token.word);
        for (const part of perChar ? graphemes(token.text) : [token.text]) {
          const before = prefix ? group.measure(prefix) + spacing * graphemes(prefix).length : 0;
          const w = group.measure(part) + spacing * (graphemes(part).length - 1);
          glyphs.push({ text: part, cx: x0 + before + w / 2, cy, w, px: group.px, rot: 0, word, line: lineIndex, sub: group.sub });
          prefix += part;
        }
      }
      if (curve) {
        const run = glyphs.slice(first);
        // Spaces take their own place on the path, so letters stay centred.
        const advances = [];
        const slots = run.map((g, i) => {
          const before = run[i - 1];
          const gap = before ? (g.cx - g.w / 2) - (before.cx + before.w / 2) : 0;
          if (gap > 0.5) advances.push(gap);
          advances.push(Math.max(1, g.w));
          return advances.length - 1;
        });
        const placed = curve.shape === "wave" ? waveLayout(advances, (curve.angle / 360) * group.px * 2) : arcLayout(advances, curve.angle);
        run.forEach((g, i) => {
          const at = placed[slots[i]];
          g.cx = at.x;
          g.cy = cy + at.y;
          g.rot = at.rot;
        });
      }
    }
    if (!group.sub) wordBase += highest + 1;
  }
  glyphs.forEach((g, i) => (g.order = i));
  return { glyphs, lines, width, height, spacing, curved: Boolean(curve) };
}

function blockBounds(block) {
  let x0 = -block.width / 2;
  let x1 = block.width / 2;
  let y0 = -block.height / 2;
  let y1 = block.height / 2;
  if (block.curved) {
    x0 = y0 = Infinity;
    x1 = y1 = -Infinity;
    for (const g of block.glyphs) {
      const r = Math.hypot(g.w, g.px * 1.2) / 2;
      x0 = Math.min(x0, g.cx - r);
      x1 = Math.max(x1, g.cx + r);
      y0 = Math.min(y0, g.cy - r);
      y1 = Math.max(y1, g.cy + r);
    }
    if (!block.glyphs.length) x0 = x1 = y0 = y1 = 0;
  }
  return { x0, x1, y0, y1 };
}

// ---------------------------------------------------------------- decorations

function shadowSpec(shadow, px, scale) {
  if (!shadow) return null;
  if (shadow.units === "cc") {
    const distance = ((shadow.distance ?? 8) / 100) * px * 0.8;
    const angle = ((shadow.angle ?? -45) * Math.PI) / 180;
    return { color: colorCss(shadow.color, shadow.opacity ?? 0.9), blur: ((shadow.blurriness ?? 15) / 100) * px * 0.7, x: Math.cos(angle) * distance, y: -Math.sin(angle) * distance };
  }
  const distance = (shadow.distance ?? 4) * scale;
  const angle = ((shadow.angle ?? 45) * Math.PI) / 180;
  return { color: colorCss(shadow.color || "#000000", shadow.opacity ?? 0.6), blur: (shadow.blur ?? 8) * scale, x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
}

function glowSpec(glow, px, scale, fallback) {
  if (!glow) return null;
  if (glow.units === "cc") {
    const intensity = glow.intensity ?? 50;
    const blur = ((glow.range ?? 30) / 100) * px * 0.9;
    const directional = glow.style === "directional";
    return {
      color: colorCss(glow.color || fallback, Math.min(1, 0.35 + intensity / 100)),
      blur,
      passes: 1 + Math.round(intensity / 30),
      radial: glow.style === "radial",
      x: directional ? ((glow.angleX ?? 0) / 50) * blur : 0,
      y: directional ? ((glow.angleY ?? 0) / 50) * blur : 0,
    };
  }
  return { color: colorCss(glow.color || fallback), blur: (glow.size ?? 16) * scale, passes: 1, x: 0, y: 0 };
}

function strokeList(style, px, scale) {
  const radius = (s) => (s.thickness != null ? strokePx(s.thickness, px) : (s.width || 0) * scale);
  const list = [];
  for (const s of style.strokes || []) if (s) list.push({ color: s.color, r: radius(s) });
  if (style.stroke) list.push({ color: style.stroke.color || "#000000", r: radius(style.stroke) });
  return list.filter((s) => s.r > 0).sort((a, b) => b.r - a.r);
}

function extrudeSpec(style, px) {
  const e = style.extrude;
  if (!e || !e.depth) return null;
  const depth = (e.depth / 100) * px * 0.28;
  const angle = ((e.angle ?? 45) * Math.PI) / 180;
  return { color: e.color || "#000000", depth, x: Math.cos(angle), y: Math.sin(angle) };
}

function fillPaint(ctx, style, box, ox, oy, color) {
  const fill = style.fill;
  if (color || !fill?.stops?.length) return colorCss(color || style.color);
  const cx = (box.x0 + box.x1) / 2 - ox;
  const cy = (box.y0 + box.y1) / 2 - oy;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  let gradient;
  if (fill.type === "radial") gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2);
  else {
    const angle = ((fill.angle ?? 90) * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    gradient = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  }
  for (const [at, value] of fill.stops) gradient.addColorStop(Math.min(1, Math.max(0, at)), colorCss(value));
  return gradient;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function backgroundRects(style, block, px, scale) {
  const bg = style.background;
  if (!bg || bg.opacity === 0 || block.curved) return [];
  const cc = bg.units === "cc";
  const padX = cc ? ((bg.width ?? 30) / 100) * px : (bg.padding ?? 16) * scale;
  const padY = cc ? ((bg.height ?? 30) / 100) * px * 0.6 : ((bg.padding ?? 16) * scale) / 2;
  const dx = cc ? (((bg.offsetX ?? 50) - 50) / 50) * px : 0;
  const dy = cc ? (((bg.offsetY ?? 50) - 50) / 50) * px : 0;
  let rects;
  if (block.vertical || !block.lines.length || (cc && bg.style !== "lines")) {
    rects = [{ x: -block.width / 2, y: -block.height / 2, w: block.width, h: block.height }];
  } else {
    rects = block.lines.map((l) => ({ x: l.x0, y: l.cy - (l.px * (style.lineHeight || 1.2)) / 2, w: l.width, h: l.px * (style.lineHeight || 1.2) }));
  }
  return rects.map((r) => {
    const out = { x: r.x - padX + dx, y: r.y - padY + dy, w: r.w + padX * 2, h: r.h + padY * 2 };
    out.r = cc ? ((bg.round ?? 20) / 100) * (Math.min(out.w, out.h) / 2) : (bg.radius ?? 8) * scale;
    return out;
  });
}

// ---------------------------------------------------------------- painting

// Per-glyph animation state: offset, scale, rotation, alpha and colour.
function animateGlyphs(block, { textAnim = [], caption = null, keywords = null, reveal = 1, style }) {
  const glyphs = block.glyphs;
  const states = glyphs.map((g) => ({ g, x: g.cx, y: g.cy, scale: 1, rot: g.rot, alpha: 1, color: null, clipWord: null }));
  const main = states.filter((s) => !s.g.sub);

  if (textAnim.length) {
    const wordKeys = [...new Set(glyphs.map((g) => `${g.line}:${g.word}`))];
    const centres = new Map(wordKeys.map((key) => {
      const own = glyphs.filter((g) => `${g.line}:${g.word}` === key);
      const x0 = Math.min(...own.map((g) => g.cx - g.w / 2));
      const x1 = Math.max(...own.map((g) => g.cx + g.w / 2));
      return [key, [(x0 + x1) / 2, own.reduce((n, g) => n + g.cy, 0) / own.length]];
    }));
    for (const unit of ["char", "word", "all"]) {
      const items = textAnim.filter((a) => a.unit === unit);
      if (!items.length) continue;
      states.forEach((s, i) => {
        const key = `${s.g.line}:${s.g.word}`;
        const index = unit === "char" ? i : unit === "word" ? wordKeys.indexOf(key) : 0;
        const count = unit === "char" ? states.length : unit === "word" ? wordKeys.length : 1;
        const t = unitTransform(items, index, count);
        if (unit !== "char") {
          const [px0, py0] = unit === "word" ? centres.get(key) : [0, 0];
          s.x = px0 + (s.x - px0) * t.scale;
          s.y = py0 + (s.y - py0) * t.scale;
        }
        s.x += t.dx * s.g.px;
        s.y += t.dy * s.g.px;
        s.scale *= t.scale;
        s.rot += t.rot;
        s.alpha *= t.alpha;
        if (t.hue != null) s.color = hsl(t.hue);
      });
    }
  }

  if (keywords?.size) {
    for (const s of main) {
      const own = main.filter((o) => o.g.word === s.g.word).map((o) => o.g.text).join("");
      if (keywords.has(normalizeWord(own)) || keywords.has(normalizeWord(s.g.text))) s.color = style.keywordColor || KEYWORD_COLOR;
    }
  }

  let box = null;
  let underline = null;
  if (caption) {
    const { id, words, color, t } = caption;
    const states_ = wordStates(words, t);
    const activeIndex = states_.findIndex((w) => w.state === "active");
    const extent = (list) => {
      if (!list.length) return null;
      return {
        x0: Math.min(...list.map((s) => s.x - s.g.w / 2)),
        x1: Math.max(...list.map((s) => s.x + s.g.w / 2)),
        y: list[0].y,
        px: list[0].g.px,
      };
    };
    const active = main.filter((s) => s.g.word === activeIndex);
    const current = activeIndex >= 0 ? states_[activeIndex] : null;
    const speaking = current && current.progress < 1;

    for (const s of main) {
      const state = states_[s.g.word]?.state || (s.g.word < 0 ? "spoken" : "unspoken");
      if (id === "karaoke") {
        if (state === "spoken") s.color = color;
      } else if (id === "word-color" || id === "word-pop" || id === "word-bounce" || id === "word-underline") {
        if (state === "active") s.color = color;
      } else if (id === "read-along") {
        if (state !== "unspoken") s.color = color;
      } else if (id === "dim-unspoken") {
        if (state === "unspoken") s.alpha *= 0.4;
      } else if (id === "word-reveal") {
        if (state === "unspoken") s.alpha = 0;
      } else if (id === "one-word") {
        if (s.g.word !== Math.max(0, activeIndex)) s.alpha = 0;
      }
    }
    if (current) {
      const bounds = extent(active);
      if (id === "karaoke" && bounds) {
        const edge = bounds.x0 + (bounds.x1 - bounds.x0) * current.progress;
        for (const s of active) s.clipWord = { edge, color };
      }
      if (id === "word-pop") {
        const bump = 1 + 0.18 * Math.min(1, current.progress * 5);
        const centre = bounds ? (bounds.x0 + bounds.x1) / 2 : 0;
        for (const s of active) {
          s.x = centre + (s.x - centre) * bump;
          s.scale *= bump;
        }
      }
      if (id === "word-bounce" && speaking) for (const s of active) s.y -= Math.sin(Math.PI * current.progress) * s.g.px * 0.22;
      if (id === "word-box" && bounds) {
        box = { ...bounds, color };
        for (const s of active) s.color = luminance(color) > 0.55 ? "#111111" : "#ffffff";
      }
      if (id === "word-underline" && bounds) underline = { ...bounds, color };
    }
    if (id === "one-word") {
      const index = Math.max(0, activeIndex);
      const only = main.filter((s) => s.g.word === index);
      const bounds = extent(only);
      if (bounds) {
        const centre = (bounds.x0 + bounds.x1) / 2;
        for (const s of only) {
          s.x -= centre;
          s.y = 0;
        }
      }
    }
    if (id === "line-focus") {
      const line = active[0]?.g.line ?? main[0]?.g.line ?? 0;
      const y = block.lines[line]?.cy ?? 0;
      for (const s of main) {
        if (s.g.line !== line) s.alpha = 0;
        else s.y -= y;
      }
    }
    if (id === "typewriter") {
      for (const s of main) {
        const word = states_[s.g.word];
        if (!word || word.state === "spoken") continue;
        if (word.state === "unspoken") s.alpha = 0;
        else {
          const own = main.filter((o) => o.g.word === s.g.word);
          if (own.indexOf(s) >= Math.ceil(own.length * Math.min(1, word.progress * 1.25))) s.alpha = 0;
        }
      }
    }
  }

  if (reveal < 1) {
    const shown = Math.ceil(states.length * Math.max(0, reveal) - 1e-6);
    states.forEach((s, i) => {
      if (i >= shown) s.alpha = 0;
    });
  }
  return { states, box, underline };
}

const hsl = (hue) => {
  const h = ((hue % 360) + 360) % 360;
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 0.6 - 0.4 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};

function drawGlyph(ctx, s, ox, oy, paint) {
  if (s.alpha <= 0.002 || s.scale <= 0.001) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, s.alpha);
  ctx.translate(ox + s.x, oy + s.y);
  if (s.rot) ctx.rotate(s.rot);
  if (s.scale !== 1) ctx.scale(s.scale, s.scale);
  paint(-s.g.w / 2, 0);
  ctx.restore();
}

// Draws the glyphs themselves (extrusion, strokes, fill, highlight) onto ctx,
// with the block centre at (ox, oy).
function paintBody(ctx, block, style, { states, underline }, ox, oy, { px, scale }) {
  const bounds = blockBounds(block);
  const strokes = strokeList(style, px, scale);
  const extrude = extrudeSpec(style, px);
  const hollow = !style.fill && alphaOf(style.color) === 0;
  const setFont = (s) => {
    ctx.font = fontString(style, s.g.px);
    setSpacing(ctx, block.vertical ? 0 : block.spacing);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
  };

  if (extrude) {
    const steps = Math.min(64, Math.max(1, Math.round(extrude.depth)));
    for (let i = steps; i >= 1; i -= 1) {
      const d = (extrude.depth * i) / steps;
      for (const s of states) {
        drawGlyph(ctx, s, ox + extrude.x * d, oy + extrude.y * d, (x, y) => {
          setFont(s);
          ctx.fillStyle = colorCss(extrude.color);
          if (strokes.length) {
            ctx.strokeStyle = colorCss(extrude.color);
            ctx.lineWidth = strokes[strokes.length - 1].r * 2;
            ctx.strokeText(s.g.text, x, y);
          }
          ctx.fillText(s.g.text, x, y);
        });
      }
    }
  }
  for (const stroke of strokes) {
    for (const s of states) {
      drawGlyph(ctx, s, ox, oy, (x, y) => {
        setFont(s);
        ctx.strokeStyle = colorCss(stroke.color);
        ctx.lineWidth = stroke.r * 2;
        ctx.strokeText(s.g.text, x, y);
      });
    }
  }
  for (const s of states) {
    drawGlyph(ctx, s, ox, oy, (x, y) => {
      setFont(s);
      const groupColor = s.color || (s.g.sub ? style.sub?.color : null);
      if (hollow && !groupColor) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "#000";
        ctx.fillText(s.g.text, x, y);
        return;
      }
      ctx.fillStyle = fillPaint(ctx, style, bounds, s.x, s.y, groupColor);
      ctx.fillText(s.g.text, x, y);
      if (s.clipWord) {
        // Karaoke: the spoken part of the current word in the highlight colour.
        const width = s.clipWord.edge - (s.x - s.g.w / 2);
        if (width > 0) {
          ctx.beginPath();
          ctx.rect(x, y - s.g.px, width, s.g.px * 2);
          ctx.clip();
          ctx.fillStyle = colorCss(s.clipWord.color);
          ctx.fillText(s.g.text, x, y);
        }
      }
    });
  }
  if (style.innerHighlight) {
    for (const s of states) {
      drawGlyph(ctx, s, ox, oy, (x, y) => {
        setFont(s);
        // A thin lit edge along the top of every letter.
        ctx.globalCompositeOperation = "source-atop";
        const gradient = ctx.createLinearGradient(0, -s.g.px / 2, 0, s.g.px / 4);
        gradient.addColorStop(0, colorCss(style.innerHighlight.color, style.innerHighlight.opacity ?? 0.5));
        gradient.addColorStop(1, colorCss(style.innerHighlight.color, 0));
        ctx.strokeStyle = gradient;
        ctx.lineWidth = Math.max(1, s.g.px * 0.035);
        ctx.strokeText(s.g.text, x, y);
      });
    }
  }
  if (style.underline && !block.curved && !block.vertical) {
    block.lines.forEach((line, i) => {
      const own = states.filter((s) => s.g.line === i && s.alpha > 0.002);
      if (!own.length) return;
      const x0 = Math.min(...own.map((s) => s.x - s.g.w / 2));
      const x1 = Math.max(...own.map((s) => s.x + s.g.w / 2));
      ctx.fillStyle = colorCss(style.color);
      ctx.fillRect(ox + x0, oy + own[0].y + line.px * 0.46, x1 - x0, Math.max(1, line.px * 0.06));
    });
  }
  if (underline) {
    ctx.fillStyle = colorCss(underline.color);
    ctx.fillRect(ox + underline.x0, oy + underline.y + underline.px * 0.5, underline.x1 - underline.x0, Math.max(2, underline.px * 0.09));
  }
}

function effectMargin(style, px, scale, animated) {
  const shadow = shadowSpec(style.shadow, px, scale);
  const glow = glowSpec(style.glow, px, scale, style.color);
  const strokes = strokeList(style, px, scale);
  const extrude = extrudeSpec(style, px);
  let m = (strokes[0]?.r || 0) + (extrude?.depth || 0);
  if (shadow) m += Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) + shadow.blur * 1.2;
  if (glow) m += glow.blur * 1.5 + Math.max(Math.abs(glow.x), Math.abs(glow.y));
  if (animated) m += px * 1.8;
  return m + px * 0.3 + 4;
}

// Renders a laid-out block with all of its decorations to a canvas whose
// centre is the block centre.
function renderBlock(block, style, { px, scale, anim = {}, animated = false }) {
  const bounds = blockBounds(block);
  const rects = backgroundRects(style, block, px, scale);
  const bubble = style.bubble && !block.curved ? getBubble(style.bubble.id) : null;
  let frame = null;
  let halfW = Math.max(-bounds.x0, bounds.x1);
  let halfH = Math.max(-bounds.y0, bounds.y1);
  if (bubble) {
    const bx = bubble.pad.x * px;
    const by = bubble.pad.y * px;
    frame = { x: -block.width / 2 - bx, y: -block.height / 2 - by, w: block.width + bx * 2, h: block.height + by * 2 };
    halfW = Math.max(halfW, frame.w / 2 + (bubble.tail + 0.4) * px);
    halfH = Math.max(halfH, frame.h / 2 + (bubble.tail + 0.3) * px);
  }
  for (const r of rects) {
    halfW = Math.max(halfW, -r.x, r.x + r.w);
    halfH = Math.max(halfH, -r.y, r.y + r.h);
  }
  const margin = effectMargin(style, px, scale, animated);
  let width = Math.ceil((halfW + margin) * 2);
  let height = Math.ceil((halfH + margin) * 2);
  const k = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = createCanvas();
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext("2d");
  if (k !== 1) ctx.scale(k, k);
  const ox = width / 2;
  const oy = height / 2;
  const painted = animateGlyphs(block, { ...anim, style });

  if (bubble) {
    bubble.draw(ctx, { ...frame, x: ox + frame.x, y: oy + frame.y }, {
      px,
      color: colorCss(style.bubble.color || bubble.color),
      line: colorCss(style.bubble.line || bubble.line),
      lineWidth: Math.max(1, px * 0.05),
    });
  }
  if (rects.length) {
    ctx.fillStyle = colorCss(style.background.color || "#000000", style.background.opacity ?? 1);
    for (const r of rects) {
      roundRect(ctx, ox + r.x, oy + r.y, r.w, r.h, r.r);
      ctx.fill();
    }
  }
  if (painted.box) {
    const b = painted.box;
    ctx.fillStyle = colorCss(b.color);
    roundRect(ctx, ox + b.x0 - b.px * 0.14, oy + b.y - b.px * 0.62, b.x1 - b.x0 + b.px * 0.28, b.px * 1.24, b.px * 0.18);
    ctx.fill();
  }

  const textStyle = bubble ? { ...style, color: style.bubble.textColor || bubble.textColor, fill: null } : style;
  const shadow = shadowSpec(style.shadow, px, scale);
  const glow = glowSpec(style.glow, px, scale, textStyle.color);
  const hollow = !textStyle.fill && alphaOf(textStyle.color) === 0;
  if (!shadow && !glow && !hollow && !textStyle.innerHighlight) {
    paintBody(ctx, block, textStyle, painted, ox, oy, { px, scale });
  } else {
    const body = createCanvas();
    body.width = canvas.width;
    body.height = canvas.height;
    const bctx = body.getContext("2d");
    if (k !== 1) bctx.scale(k, k);
    paintBody(bctx, block, textStyle, painted, ox, oy, { px, scale });
    ctx.save();
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    if (glow) {
      // Draw the text far off screen so only its blurred shadow lands here.
      const off = canvas.width * 2;
      for (let i = 0; i < glow.passes; i += 1) {
        ctx.shadowColor = glow.color;
        ctx.shadowBlur = glow.blur * k * (glow.radial && i % 2 ? 2 : 1);
        ctx.shadowOffsetX = off + glow.x * k;
        ctx.shadowOffsetY = glow.y * k;
        ctx.drawImage(body, -off, 0);
      }
      ctx.shadowColor = "transparent";
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.shadowBlur = 0;
    }
    if (shadow) {
      ctx.shadowColor = shadow.color;
      ctx.shadowBlur = shadow.blur * k;
      ctx.shadowOffsetX = shadow.x * k;
      ctx.shadowOffsetY = shadow.y * k;
    }
    ctx.drawImage(body, 0, 0);
    ctx.restore();
  }
  // `content` is the visible text box (without effect margins).
  // Cloud and burst bubbles reach a little past their frame.
  const content = { width: Math.max(block.width, (frame?.w || 0) * 1.08, ...rects.map((r) => r.w)), height: Math.max(block.height, (frame?.h || 0) * 1.12), x: 0, y: 0 };
  return { canvas, width, height, content };
}

// ---------------------------------------------------------------- templates

function resolveColors(value, colors) {
  if (typeof value === "string") return value.startsWith("@") ? colors[value.slice(1)] || "#ffffff" : value;
  if (Array.isArray(value)) return value.map((v) => resolveColors(v, colors));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveColors(v, colors)]));
  return value;
}

function drawShape(ctx, kind, cx, cy, size, color) {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  if (kind === "bell") {
    ctx.moveTo(cx - s * 0.85, cy + s * 0.5);
    ctx.quadraticCurveTo(cx - s * 0.55, cy + s * 0.2, cx - s * 0.55, cy - s * 0.2);
    ctx.bezierCurveTo(cx - s * 0.55, cy - s, cx + s * 0.55, cy - s, cx + s * 0.55, cy - s * 0.2);
    ctx.quadraticCurveTo(cx + s * 0.55, cy + s * 0.2, cx + s * 0.85, cy + s * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.68, s * 0.22, 0, Math.PI * 2);
  } else if (kind === "thumb") {
    ctx.rect(cx - s * 0.9, cy - s * 0.1, s * 0.4, s);
    ctx.moveTo(cx - s * 0.35, cy);
    ctx.quadraticCurveTo(cx, cy - s * 0.3, cx + s * 0.05, cy - s * 0.95);
    ctx.quadraticCurveTo(cx + s * 0.55, cy - s * 0.85, cx + s * 0.3, cy - s * 0.2);
    ctx.lineTo(cx + s * 0.9, cy - s * 0.2);
    ctx.lineTo(cx + s * 0.65, cy + s * 0.9);
    ctx.lineTo(cx - s * 0.35, cy + s * 0.9);
    ctx.closePath();
  } else if (kind === "plus") {
    ctx.rect(cx - s * 0.6, cy - s * 0.12, s * 1.2, s * 0.24);
    ctx.rect(cx - s * 0.12, cy - s * 0.6, s * 0.24, s * 1.2);
  } else if (kind === "quote") {
    for (const dx of [-s * 0.45, s * 0.45]) {
      ctx.moveTo(cx + dx + s * 0.3, cy);
      ctx.arc(cx + dx, cy, s * 0.3, 0, Math.PI * 2);
      ctx.moveTo(cx + dx - s * 0.3, cy);
      ctx.quadraticCurveTo(cx + dx - s * 0.3, cy - s * 0.6, cx + dx + s * 0.2, cy - s * 0.75);
      ctx.lineTo(cx + dx + s * 0.2, cy - s * 0.2);
    }
  } else if (kind === "pin") {
    ctx.moveTo(cx, cy + s * 0.95);
    ctx.bezierCurveTo(cx - s * 1.1, cy - s * 0.2, cx - s * 0.7, cy - s * 0.95, cx, cy - s * 0.95);
    ctx.bezierCurveTo(cx + s * 0.7, cy - s * 0.95, cx + s * 1.1, cy - s * 0.2, cx, cy + s * 0.95);
    ctx.moveTo(cx + s * 0.27, cy - s * 0.3);
    ctx.arc(cx, cy - s * 0.3, s * 0.27, 0, Math.PI * 2, true);
  } else if (kind === "arrow") {
    ctx.moveTo(cx - s * 0.8, cy - s * 0.18);
    ctx.lineTo(cx + s * 0.1, cy - s * 0.18);
    ctx.lineTo(cx + s * 0.1, cy - s * 0.6);
    ctx.lineTo(cx + s * 0.85, cy);
    ctx.lineTo(cx + s * 0.1, cy + s * 0.6);
    ctx.lineTo(cx + s * 0.1, cy + s * 0.18);
    ctx.lineTo(cx - s * 0.8, cy + s * 0.18);
    ctx.closePath();
  } else {
    ctx.arc(cx, cy, s * 0.8, 0, Math.PI * 2);
  }
  ctx.fill();
}

function renderTemplate(layer, scale, canvasWidth, canvasHeight) {
  const material = layer.material;
  const tpl = getTemplate(material.template.id);
  if (!tpl) return null;
  const spec = material.template;
  const fields = { ...templateDefaults(tpl), ...(spec.fields || {}) };
  const colors = { ...tpl.colors, ...(spec.colors || {}) };
  const overrides = { ...(spec.style || {}) };
  const duration = (layer.segment.duration || tpl.duration * 1e6) / 1e6;
  const t = (layer.local || 0) / 1e6;
  const states = tpl.layers.map((item) => layerState(item.anim, t, duration));
  const swing = tpl.layers.some((l) => l.swing) && t < 2.4 ? Math.round(Math.sin(t * 14) * Math.max(0, 1 - Math.abs(t - 1.2)) * 100) / 100 : 0;
  const key = JSON.stringify(["tpl", spec, scale, canvasWidth, canvasHeight, swing, states.map((s) => Object.values(s).map((v) => Math.round(v * 500)))]);
  const hit = cache.get(key);
  if (hit) return hit;

  const styleFor = (item) => ({
    ...DEFAULT_TEXT_STYLE,
    ...resolveColors({ ...item, type: undefined, anim: undefined, x: undefined, y: undefined, maxWidth: undefined }, colors),
    ...overrides,
    ...(spec.fieldStyles?.[item.field] || {}),
  });
  const unit = (Math.min(canvasWidth, canvasHeight) / 1080) * scale;
  const blocks = new Map();
  const layout = layoutTemplate(tpl, fields, (item, value) => {
    const style = styleFor(item);
    const size = spec.fieldStyles?.[item.field]?.size ?? item.size;
    const block = layoutBlock({ style, text: value || " ", px: size * unit, scale: unit, maxWidth: (item.maxWidth || 1500) * unit, perChar: item.anim?.[0] === "type" });
    blocks.set(item, { block, style, px: size * unit });
    return { width: block.width / unit, height: block.height / unit };
  });
  const { bounds } = layout;
  let halfW = Math.max(-bounds.x0, bounds.x1) + 130;
  let halfH = Math.max(-bounds.y0, bounds.y1) + 110;
  // Long text shrinks the whole design so it stays inside the frame.
  const fit = Math.min(1, (canvasWidth * scale * 0.98) / ((halfW - 100) * 2 * unit));
  const k = unit * fit;
  const width = Math.min(MAX_SIDE, Math.ceil(halfW * 2 * k));
  const height = Math.min(MAX_SIDE, Math.ceil(halfH * 2 * k));
  const canvas = createCanvas();
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext("2d");
  const ox = width / 2;
  const oy = height / 2;

  layout.items.forEach((entry, i) => {
    const item = entry.layer;
    const state = states[i];
    if (state.alpha <= 0 || state.scale <= 0.001 || state.scaleX <= 0.001) return;
    const box = { x: entry.box.x * k, y: entry.box.y * k, w: entry.box.w * k, h: entry.box.h * k };
    const cx = ox + box.x + box.w / 2 + state.dx * k;
    const cy = oy + box.y + box.h / 2 + state.dy * k;
    ctx.save();
    ctx.globalAlpha = state.alpha;
    if (state.wipe < 1) {
      ctx.beginPath();
      ctx.rect(cx - box.w / 2 - 60 * k, cy - box.h / 2 - 60 * k, (box.w + 120 * k) * state.wipe, box.h + 120 * k);
      ctx.clip();
    }
    ctx.translate(cx, cy);
    ctx.scale(state.scale * state.scaleX, state.scale);
    if (item.type === "text") {
      const { block, style, px } = blocks.get(item);
      const rendered = renderBlock(block, style, { px, scale: unit, anim: { reveal: state.reveal } });
      ctx.scale(fit, fit);
      ctx.drawImage(rendered.canvas, -rendered.width / 2, -rendered.height / 2, rendered.width, rendered.height);
    } else if (item.type === "rect") {
      const fill = resolveColors(item.fill, colors);
      const radius = (item.radius || 0) * k;
      if (item.glow) {
        ctx.shadowColor = colorCss(resolveColors(item.glow, colors));
        ctx.shadowBlur = 30 * k;
      }
      roundRect(ctx, -box.w / 2, -box.h / 2, box.w, box.h, radius);
      if (fill) {
        ctx.fillStyle = colorCss(fill);
        ctx.fill();
        if (item.tail) {
          ctx.beginPath();
          ctx.moveTo(-box.w * 0.3, box.h / 2 - 1);
          ctx.lineTo(-box.w * 0.36, box.h / 2 + 34 * k);
          ctx.lineTo(-box.w * 0.14, box.h / 2 - 1);
          ctx.fill();
        }
      }
      if (item.stroke) {
        ctx.strokeStyle = colorCss(resolveColors(item.stroke.color, colors));
        ctx.lineWidth = item.stroke.width * k;
        ctx.stroke();
      }
    } else if (item.type === "circle") {
      ctx.fillStyle = colorCss(resolveColors(item.fill, colors));
      ctx.beginPath();
      ctx.arc(0, 0, item.r * k, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === "shape") {
      if (item.swing && swing) ctx.rotate(swing * 0.35);
      drawShape(ctx, item.kind, 0, 0, item.size * k, colorCss(resolveColors(item.fill, colors)));
    }
    ctx.restore();
  });
  // Designs need not be centred on the clip: x, y is the offset of their middle.
  const content = { width: (bounds.x1 - bounds.x0) * k, height: (bounds.y1 - bounds.y0) * k, x: ((bounds.x0 + bounds.x1) / 2) * k, y: ((bounds.y0 + bounds.y1) / 2) * k };
  return remember(key, { canvas, width, height, content });
}

// ---------------------------------------------------------------- entry point

// Clip-level style (keyframes write here) over the material's style. Nested
// decorations merge, so keyframing one value keeps the rest.
export function mergeStyle(base, override) {
  const style = { ...DEFAULT_TEXT_STYLE, ...(base || {}) };
  for (const [key, value] of Object.entries(override || {})) {
    if (value === undefined) continue;
    const own = style[key];
    style[key] = value && own && typeof value === "object" && typeof own === "object" && !Array.isArray(value) ? { ...own, ...value } : value;
  }
  return style;
}

// Returns { canvas, width, height, content } in preview pixels for a text or
// sticker layer. `layer.reveal` (0..1) shows only the first part of the
// characters (typewriter). Pass `supersample` to get extra canvas resolution
// for clips scaled above 100% (width and height stay the same).
export function renderText(layer, scale, { canvasWidth = 1920, canvasHeight = 1080, supersample = false } = {}) {
  const material = layer.material;
  if (material.kind === "sticker") return renderSticker(material, scale, canvasHeight);
  const boost = supersample ? Math.min(4, Math.max(1, layer.transform?.scale ?? 1)) : 1;
  if (boost > 1) {
    const big = renderText({ ...layer, transform: { ...layer.transform, scale: 1 } }, scale * boost, { canvasWidth, canvasHeight });
    return big && { canvas: big.canvas, width: big.width / boost, height: big.height / boost, content: { width: big.content.width / boost, height: big.content.height / boost, x: big.content.x / boost, y: big.content.y / boost } };
  }
  if (material.template) return renderTemplate(layer, scale, canvasWidth, canvasHeight);

  const segment = layer.segment;
  const style = mergeStyle(material.style, segment.style);
  const text = String(segment.text ?? material.text ?? "");
  const sub = String(segment.sub ?? material.sub ?? "");
  const words = segment.words?.length ? segment.words : null;
  const local = layer.local || 0;
  const wordTime = local + (segment.sourceStart || 0);

  const captionId = segment.captionAnim?.id || (style.highlight && words ? "word-color" : null);
  const captionColor = segment.captionAnim?.color || style.highlight || KEYWORD_COLOR;
  // Without speech timings, caption animations spread the words evenly.
  let timed = words;
  if (captionId && !timed) {
    const tokens = tokenize(applyCase(text, style.case)).filter((t) => !t.space);
    const count = tokens.length ? tokens[tokens.length - 1].word + 1 : 0;
    const each = (segment.duration || 0) / Math.max(1, count);
    timed = Array.from({ length: count }, (_, i) => ({ start: i * each, end: (i + 1) * each, text: tokens.filter((t) => t.word === i).map((t) => t.text).join("") }));
  }
  const captionTime = words ? wordTime : local;
  const caption = captionId && timed?.length ? { id: captionId, words: timed, color: captionColor, t: captionTime } : null;

  const textAnim = activeTextAnimations(segment, local);
  let reveal = layer.reveal ?? 1;
  if (segment.typewriter || material.typewriter) reveal = Math.min(reveal, Math.min(1, (layer.progress ?? 1) * 3));

  const wordPhase = caption
    ? wordStates(caption.words, caption.t).map((w) => (w.state === "active" ? [w.state, Math.round(w.progress * 40)] : w.state[0]))
    : null;
  const animPhase = textAnim.map((a) => [a.def.id, a.def.kind, Math.round((a.p ?? a.t) * 200), a.dir]);
  const key = JSON.stringify([text, sub, style, material.keywords, scale, canvasWidth, canvasHeight, captionId, captionColor, wordPhase, animPhase, segment.textAnim ? segment.textAnim : 0, Math.round(reveal * 200), words ? words.map((w) => w.text) : null]);
  const hit = cache.get(key);
  if (hit) return hit;

  const unit = (Math.min(canvasWidth, canvasHeight) / 1080) * scale;
  let px = style.size * unit;
  // Effect offsets in the older px units follow the same canvas scale.
  const wrapWidth = canvasWidth * scale * (style.box?.w || style.maxWidth || 0.9);
  const perChar = Boolean(style.curve?.angle) || textAnim.some((a) => a.unit === "char") || reveal < 1 || captionId === "typewriter";
  const build = (size) => layoutBlock({ style, text, sub, words, px: size, scale, maxWidth: wrapWidth, perChar });
  if (style.autoFit && style.box) {
    px = fitSize(px, { width: style.box.w * canvasWidth * scale, height: style.box.h * canvasHeight * scale }, build, 8 * unit);
  }
  const block = build(px);
  const keywords = material.keywords?.length ? new Set(material.keywords.map(normalizeWord)) : null;
  const animated = Boolean(segment.textAnim || captionId);
  return remember(key, renderBlock(block, style, { px, scale, animated, anim: { textAnim, caption, keywords, reveal } }));
}

const imageCache = new Map();

// Stickers: an emoji (`emoji`), an SVG/PNG (`src`), or a drawn shape
// (`shape`: rect|circle|triangle|star|heart|arrow with `color`).
function renderSticker(material, scale, canvasHeight) {
  const base = Math.round(canvasHeight * 0.25 * scale);
  const key = JSON.stringify(["sticker", material.id, material.emoji, material.src, material.shape, material.color, base]);
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = createCanvas();
  canvas.width = base;
  canvas.height = base;
  const ctx = canvas.getContext("2d");
  if (material.emoji) {
    ctx.font = `${Math.round(base * 0.82)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(material.emoji, base / 2, base / 2 + base * 0.04);
  } else if (material.src) {
    let image = imageCache.get(material.src);
    if (!image) {
      image = new Image();
      image.crossOrigin = "anonymous";
      image.src = material.src;
      imageCache.set(material.src, image);
    }
    if (!image.complete || !image.naturalWidth) return null;
    const ratio = image.naturalWidth / image.naturalHeight;
    canvas.width = ratio >= 1 ? base : Math.round(base * ratio);
    canvas.height = ratio >= 1 ? Math.round(base / ratio) : base;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  } else if (material.shape) {
    drawStickerShape(ctx, material.shape, base, material.color || "#ffffff");
  }
  return remember(key, { canvas, width: canvas.width, height: canvas.height });
}

function drawStickerShape(ctx, shape, size, color) {
  ctx.fillStyle = color;
  const c = size / 2;
  ctx.beginPath();
  if (shape === "circle") ctx.arc(c, c, size * 0.45, 0, Math.PI * 2);
  else if (shape === "triangle") {
    ctx.moveTo(c, size * 0.08);
    ctx.lineTo(size * 0.94, size * 0.9);
    ctx.lineTo(size * 0.06, size * 0.9);
  } else if (shape === "star") {
    for (let i = 0; i < 10; i += 1) {
      const r = i % 2 === 0 ? size * 0.46 : size * 0.2;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
  } else if (shape === "heart") {
    ctx.moveTo(c, size * 0.85);
    ctx.bezierCurveTo(size * 0.05, size * 0.5, size * 0.2, size * 0.1, c, size * 0.3);
    ctx.bezierCurveTo(size * 0.8, size * 0.1, size * 0.95, size * 0.5, c, size * 0.85);
  } else if (shape === "arrow") {
    ctx.moveTo(size * 0.08, size * 0.4);
    ctx.lineTo(size * 0.6, size * 0.4);
    ctx.lineTo(size * 0.6, size * 0.2);
    ctx.lineTo(size * 0.94, c);
    ctx.lineTo(size * 0.6, size * 0.8);
    ctx.lineTo(size * 0.6, size * 0.6);
    ctx.lineTo(size * 0.08, size * 0.6);
  } else {
    ctx.rect(size * 0.05, size * 0.2, size * 0.9, size * 0.6);
  }
  ctx.closePath();
  ctx.fill();
}
