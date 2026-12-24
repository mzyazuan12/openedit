// Sticker designs, drawn from paths in a 100 × 100 box. Static shapes become
// sticker materials; animated ones are rendered to short transparent loops.

import { random } from "./generators.js";

const TAU = Math.PI * 2;

function poly(ctx, points, close = true) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
}

function starPath(ctx, x, y, outer, inner, points = 5, turn = 0) {
  poly(ctx, Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI / points) * i - Math.PI / 2 + turn;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  }));
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function heartPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(50, 86);
  ctx.bezierCurveTo(4, 56, 8, 14, 32, 14);
  ctx.bezierCurveTo(42, 14, 48, 22, 50, 30);
  ctx.bezierCurveTo(52, 22, 58, 14, 68, 14);
  ctx.bezierCurveTo(92, 14, 96, 56, 50, 86);
  ctx.closePath();
}

const line = (ctx, color, width = 7) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
};
const paint = (ctx, color) => {
  ctx.fillStyle = color;
  ctx.fill();
};

function head(ctx, color, x, y, angle, size = 16) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  poly(ctx, [[0, 0], [-size, -size * 0.65], [-size, size * 0.65]]);
  paint(ctx, color);
  ctx.restore();
}

function label(ctx, text, color, size = 20, y = 50) {
  ctx.fillStyle = color;
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 50, y);
}

const s = (group, id, name, color, draw) => ({ id, group, name, color, draw });

export const SHAPES = [
  s("Basic", "square", "Square", "#ffffff", (c, col) => { rounded(c, 10, 10, 80, 80, 0); paint(c, col); }),
  s("Basic", "rounded", "Rounded", "#ffffff", (c, col) => { rounded(c, 8, 20, 84, 60, 16); paint(c, col); }),
  s("Basic", "circle", "Circle", "#ffffff", (c, col) => { c.beginPath(); c.arc(50, 50, 43, 0, TAU); paint(c, col); }),
  s("Basic", "triangle", "Triangle", "#ffffff", (c, col) => { poly(c, [[50, 8], [94, 88], [6, 88]]); paint(c, col); }),
  s("Basic", "diamond", "Diamond", "#ffffff", (c, col) => { poly(c, [[50, 5], [90, 50], [50, 95], [10, 50]]); paint(c, col); }),
  s("Basic", "pentagon", "Pentagon", "#ffffff", (c, col) => { starPath(c, 50, 52, 45, 45 * Math.cos(Math.PI / 5), 5); paint(c, col); }),
  s("Basic", "hexagon", "Hexagon", "#ffffff", (c, col) => { poly(c, Array.from({ length: 6 }, (_, i) => [50 + 45 * Math.cos((i / 6) * TAU), 50 + 45 * Math.sin((i / 6) * TAU)])); paint(c, col); }),
  s("Basic", "star", "Star", "#ffd60a", (c, col) => { starPath(c, 50, 53, 46, 20); paint(c, col); }),
  s("Basic", "heart", "Heart", "#ff4d6d", (c, col) => { heartPath(c); paint(c, col); }),
  s("Basic", "ring", "Ring", "#ffffff", (c, col) => { c.beginPath(); c.arc(50, 50, 40, 0, TAU); line(c, col, 8); }),

  s("Lines", "line", "Line", "#ffffff", (c, col) => { poly(c, [[6, 50], [94, 50]], false); line(c, col, 5); }),
  s("Lines", "dashed", "Dashed", "#ffffff", (c, col) => { c.setLineDash([11, 11]); poly(c, [[8, 50], [92, 50]], false); line(c, col, 5); c.setLineDash([]); }),
  s("Lines", "dotted", "Dotted", "#ffffff", (c, col) => { c.setLineDash([0.1, 12]); poly(c, [[8, 50], [92, 50]], false); line(c, col, 7); c.setLineDash([]); }),
  s("Lines", "wavy", "Wavy", "#ffffff", (c, col) => { poly(c, Array.from({ length: 45 }, (_, i) => [6 + i * 2, 50 + Math.sin(i / 3.5) * 10]), false); line(c, col, 5); }),
  s("Lines", "zigzag", "Zigzag", "#ffffff", (c, col) => { poly(c, [[6, 60], [20, 40], [34, 60], [48, 40], [62, 60], [76, 40], [94, 60]], false); line(c, col, 5); }),

  s("Arrows", "arrow-right", "Arrow", "#ffffff", (c, col) => { poly(c, [[6, 38], [56, 38], [56, 18], [95, 50], [56, 82], [56, 62], [6, 62]]); paint(c, col); }),
  s("Arrows", "arrow-thin", "Thin arrow", "#ffffff", (c, col) => { poly(c, [[8, 50], [82, 50]], false); line(c, col, 5); head(c, col, 94, 50, 0, 18); }),
  s("Arrows", "arrow-double", "Double arrow", "#ffffff", (c, col) => { poly(c, [[18, 50], [82, 50]], false); line(c, col, 6); head(c, col, 96, 50, 0, 18); head(c, col, 4, 50, Math.PI, 18); }),
  s("Arrows", "arrow-curved", "Curved arrow", "#ffd60a", (c, col) => { c.beginPath(); c.moveTo(12, 78); c.quadraticCurveTo(24, 16, 80, 30); line(c, col, 7); head(c, col, 92, 33, 0.25, 19); }),
  s("Arrows", "arrow-loop", "Loop arrow", "#ffd60a", (c, col) => { c.beginPath(); c.moveTo(8, 70); c.bezierCurveTo(90, 90, 60, 2, 40, 34); c.bezierCurveTo(28, 56, 58, 62, 82, 42); line(c, col, 6); head(c, col, 92, 33, -0.7, 17); }),
  s("Arrows", "chevrons", "Chevrons", "#ffffff", (c, col) => { for (const x of [20, 42, 64]) { poly(c, [[x, 26], [x + 20, 50], [x, 74]], false); line(c, col, 8); } }),

  s("Callouts", "callout-line", "Leader line", "#ffffff", (c, col) => { poly(c, [[12, 86], [40, 38], [94, 38]], false); line(c, col, 4); c.beginPath(); c.arc(12, 86, 6, 0, TAU); paint(c, col); }),
  s("Callouts", "callout-box", "Callout box", "#ffffff", (c, col) => { rounded(c, 30, 12, 64, 40, 4); line(c, col, 4); poly(c, [[30, 52], [8, 88]], false); line(c, col, 4); c.beginPath(); c.arc(8, 88, 5, 0, TAU); paint(c, col); }),
  s("Callouts", "bracket", "Brackets", "#ffffff", (c, col) => { for (const [x, d] of [[10, 1], [90, -1]]) { poly(c, [[x + 14 * d, 16], [x, 16], [x, 84], [x + 14 * d, 84]], false); line(c, col, 6); } }),
  s("Callouts", "circle-mark", "Marker circle", "#ff4d4d", (c, col) => { c.beginPath(); c.ellipse(50, 50, 42, 30, -0.08, -2.6, 3.9); line(c, col, 5); }),
  s("Callouts", "underline", "Marker underline", "#ffd60a", (c, col) => { c.beginPath(); c.moveTo(6, 60); c.quadraticCurveTo(50, 44, 94, 54); c.moveTo(18, 70); c.quadraticCurveTo(52, 60, 84, 66); line(c, col, 6); }),

  s("Speech bubbles", "bubble-round", "Round bubble", "#ffffff", (c, col) => { rounded(c, 6, 12, 88, 58, 26); paint(c, col); poly(c, [[26, 66], [18, 90], [46, 68]]); paint(c, col); }),
  s("Speech bubbles", "bubble-box", "Box bubble", "#ffffff", (c, col) => { rounded(c, 6, 14, 88, 56, 6); paint(c, col); poly(c, [[58, 68], [76, 90], [76, 68]]); paint(c, col); }),
  s("Speech bubbles", "bubble-oval", "Oval bubble", "#ffffff", (c, col) => { c.beginPath(); c.ellipse(50, 44, 45, 32, 0, 0, TAU); paint(c, col); poly(c, [[30, 68], [16, 92], [50, 74]]); paint(c, col); }),
  s("Speech bubbles", "bubble-think", "Thought bubble", "#ffffff", (c, col) => { for (const [x, y, r] of [[30, 40, 20], [50, 28, 22], [70, 40, 20], [58, 54, 18], [38, 54, 18], [24, 76, 8], [12, 90, 5]]) { c.beginPath(); c.arc(x, y, r, 0, TAU); paint(c, col); } }),
  s("Speech bubbles", "bubble-shout", "Shout bubble", "#ffd60a", (c, col) => { starPath(c, 50, 50, 48, 34, 12); paint(c, col); }),

  s("Frames", "frame-thin", "Thin frame", "#ffffff", (c, col) => { rounded(c, 4, 4, 92, 92, 0); line(c, col, 3); }),
  s("Frames", "frame-double", "Double frame", "#ffffff", (c, col) => { rounded(c, 4, 4, 92, 92, 0); line(c, col, 4); rounded(c, 11, 11, 78, 78, 0); line(c, col, 2); }),
  s("Frames", "frame-corners", "Corners", "#ffffff", (c, col) => { for (const [x, y, dx, dy] of [[5, 5, 1, 1], [95, 5, -1, 1], [5, 95, 1, -1], [95, 95, -1, -1]]) { poly(c, [[x + 22 * dx, y], [x, y], [x, y + 22 * dy]], false); line(c, col, 6); } }),
  s("Frames", "frame-round", "Round frame", "#ffffff", (c, col) => { rounded(c, 6, 6, 88, 88, 22); line(c, col, 7); }),

  s("Badges", "badge-new", "New", "#e5383b", (c, col) => { starPath(c, 50, 50, 48, 40, 16); paint(c, col); label(c, "NEW", "#fff", 23); }),
  s("Badges", "badge-sale", "Sale", "#ff7a00", (c, col) => { c.beginPath(); c.arc(50, 50, 45, 0, TAU); paint(c, col); c.beginPath(); c.arc(50, 50, 38, 0, TAU); line(c, "#fff", 2); label(c, "SALE", "#fff", 23); }),
  s("Badges", "badge-live", "Live", "#e5383b", (c, col) => { rounded(c, 6, 33, 88, 34, 8); paint(c, col); c.beginPath(); c.arc(24, 50, 6, 0, TAU); paint(c, "#fff"); c.fillStyle = "#fff"; c.font = "800 22px system-ui, sans-serif"; c.textAlign = "left"; c.textBaseline = "middle"; c.fillText("LIVE", 36, 51); }),
  s("Badges", "badge-check", "Verified", "#2563eb", (c, col) => { starPath(c, 50, 50, 46, 40, 12); paint(c, col); poly(c, [[31, 51], [44, 64], [70, 37]], false); line(c, "#fff", 9); }),
  s("Badges", "badge-ribbon", "Ribbon", "#7c6cff", (c, col) => { poly(c, [[34, 50], [20, 94], [36, 86], [46, 96], [56, 54]]); paint(c, "#5b4bd6"); poly(c, [[66, 50], [80, 94], [64, 86], [54, 96], [44, 54]]); paint(c, "#5b4bd6"); c.beginPath(); c.arc(50, 40, 34, 0, TAU); paint(c, col); starPath(c, 50, 40, 20, 9); paint(c, "#fff"); }),
  s("Badges", "badge-pin", "Location pin", "#e5383b", (c, col) => { c.beginPath(); c.moveTo(50, 95); c.bezierCurveTo(8, 48, 18, 6, 50, 6); c.bezierCurveTo(82, 6, 92, 48, 50, 95); paint(c, col); c.beginPath(); c.arc(50, 36, 13, 0, TAU); paint(c, "#fff"); }),
];

// Animated: draw(ctx, color, phase) with phase 0..1 over `seconds`, periodic.
const a = (id, name, color, seconds, draw) => ({ id, name, color, seconds, draw });

export const ANIMATED = [
  a("heartbeat", "Beating heart", "#ff4d6d", 1, (c, col, p) => {
    const k = 1 + 0.14 * Math.max(0, Math.sin(p * TAU * 2)) * (p < 0.5 ? 1 : 0.4);
    c.translate(50, 50); c.scale(k * 0.85, k * 0.85); c.translate(-50, -50);
    heartPath(c); paint(c, col);
  }),
  a("spin-star", "Spinning star", "#ffd60a", 2, (c, col, p) => { starPath(c, 50, 50, 44, 20, 5, p * TAU); paint(c, col); }),
  a("bounce-arrow", "Bouncing arrow", "#ffffff", 1, (c, col, p) => {
    c.translate(0, -12 * Math.abs(Math.sin(p * Math.PI)) + 6);
    poly(c, [[38, 14], [62, 14], [62, 52], [80, 52], [50, 84], [20, 52], [38, 52]]); paint(c, col);
  }),
  a("sparkle", "Sparkles", "#fff3b0", 1.6, (c, col, p) => {
    for (const [x, y, r, off] of [[34, 36, 24, 0], [72, 26, 14, 0.35], [66, 70, 19, 0.65], [22, 76, 11, 0.85]]) {
      const k = Math.max(0, Math.sin(((p + off) % 1) * TAU));
      if (k > 0.02) { starPath(c, x, y, r * k, r * k * 0.18, 4); paint(c, col); }
    }
  }),
  a("confetti", "Confetti", "#ffffff", 2, (c, _col, p) => {
    const next = random(31);
    const colors = ["#ff4d4d", "#ffd60a", "#2dc653", "#00b4d8", "#7c6cff", "#ff4dd2"];
    for (let i = 0; i < 70; i += 1) {
      const x = next() * 100;
      const y = ((next() + p) % 1) * 112 - 6;
      const spin = next() * TAU + p * TAU * (1 + Math.floor(next() * 3));
      c.save(); c.translate(x, y); c.rotate(spin); c.fillStyle = colors[i % colors.length];
      c.fillRect(-2.4, -1.2, 4.8, 2.4); c.restore();
    }
  }),
  a("ripple", "Ripple rings", "#ffffff", 1.5, (c, col, p) => {
    for (let i = 0; i < 3; i += 1) {
      const q = (p + i / 3) % 1;
      c.globalAlpha = 1 - q;
      c.beginPath(); c.arc(50, 50, 6 + q * 40, 0, TAU); line(c, col, 4);
    }
    c.globalAlpha = 1;
    c.beginPath(); c.arc(50, 50, 6, 0, TAU); paint(c, col);
  }),
  a("spinner", "Loading ring", "#ffffff", 1, (c, col, p) => {
    c.beginPath(); c.arc(50, 50, 36, p * TAU, p * TAU + Math.PI * 1.4); line(c, col, 9);
  }),
  a("equalizer", "Equalizer", "#7c6cff", 1.2, (c, col, p) => {
    for (let i = 0; i < 7; i += 1) {
      const h = 14 + 62 * Math.abs(Math.sin(p * Math.PI * (1 + (i % 3)) + i * 1.3));
      rounded(c, 8 + i * 12.4, 88 - h, 9, h, 4); paint(c, col);
    }
  }),
  a("draw-circle", "Drawing circle", "#ff4d4d", 2, (c, col, p) => {
    const q = Math.min(1, p * 1.8);
    c.beginPath(); c.ellipse(50, 50, 43, 32, -0.08, -2.6, -2.6 + Math.max(0.01, q) * 6.6); line(c, col, 5);
  }),
  a("draw-check", "Drawing check", "#2dc653", 2, (c, col, p) => {
    const q = Math.min(1, p * 2);
    const first = Math.min(1, q / 0.4);
    const rest = Math.max(0, (q - 0.4) / 0.6);
    const points = [[18, 52], [18 + 22 * first, 52 + 22 * first]];
    if (rest > 0) points.push([40 + 42 * rest, 74 - 48 * rest]);
    if (first > 0.02) { poly(c, points, false); line(c, col, 11); }
  }),
  a("flame", "Flame", "#ff7a00", 0.8, (c, col, p) => {
    const flame = (w, top, fillColor, off) => {
      const sway = Math.sin((p + off) * TAU) * 6;
      c.beginPath(); c.moveTo(50, 94);
      c.bezierCurveTo(50 - w, 86, 50 - w * 0.9, 56, 50 + sway, top + Math.sin((p + off) * TAU * 2) * 4);
      c.bezierCurveTo(50 + w * 0.9, 56, 50 + w, 86, 50, 94); paint(c, fillColor);
    };
    flame(36, 6, col, 0); flame(22, 36, "#ffd60a", 0.3); flame(10, 62, "#fff3b0", 0.6);
  }),
  a("tap", "Tap here", "#ffffff", 1.2, (c, col, p) => {
    const press = Math.max(0, Math.sin(p * TAU));
    c.globalAlpha = 1 - p;
    c.beginPath(); c.arc(42, 34, 8 + p * 28, 0, TAU); line(c, col, 4);
    c.globalAlpha = 1;
    c.translate(0, 8 - press * 8);
    poly(c, [[42, 32], [70, 62], [56, 63], [64, 80], [54, 85], [46, 67], [36, 76]]); paint(c, col); line(c, "#141414", 2.5);
  }),
  a("bell", "Ringing bell", "#ffd60a", 1.4, (c, col, p) => {
    const swing = p < 0.6 ? Math.sin((p / 0.6) * TAU * 3) * 0.28 * (1 - p / 0.6) : 0;
    c.translate(50, 16); c.rotate(swing); c.translate(-50, -16);
    c.beginPath(); c.moveTo(20, 70); c.bezierCurveTo(32, 58, 24, 22, 50, 20); c.bezierCurveTo(76, 22, 68, 58, 80, 70); c.closePath(); paint(c, col);
    c.beginPath(); c.arc(50, 78, 8, 0, Math.PI); paint(c, col);
    c.beginPath(); c.arc(50, 17, 5, 0, TAU); paint(c, col);
  }),
  a("live-dot", "Blinking live", "#e5383b", 1, (c, col, p) => {
    rounded(c, 6, 33, 88, 34, 8); paint(c, col);
    c.globalAlpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.cos(p * TAU));
    c.beginPath(); c.arc(24, 50, 6, 0, TAU); paint(c, "#fff");
    c.globalAlpha = 1;
    c.fillStyle = "#fff"; c.font = "800 22px system-ui, sans-serif"; c.textAlign = "left"; c.textBaseline = "middle"; c.fillText("LIVE", 36, 51);
  }),
];

export const groupsOf = (list) => [...new Set(list.map((i) => i.group))];

// Draws a design into a size × size canvas.
export function drawSticker(ctx, design, size, color = design.color, phase = 0) {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(size / 100, size / 100);
  design.draw(ctx, color, phase);
  ctx.restore();
}
