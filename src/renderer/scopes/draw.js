// Paints the scopes' traces and graticules into 2D canvases.

import { LEVELS, SKIN_ANGLE, TARGETS, histogram, intensity, parade, vectorPoint, vectorscope, waveform } from "./math.js";

const GRID = "rgba(255,255,255,0.2)";
const LABEL = "#949494";
const AXIS = 28; // room for the level labels

let scratch = null;
function bitmap(width, height) {
  scratch = scratch || document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const context = scratch.getContext("2d");
  return { context, image: context.createImageData(width, height) };
}

// Draws a density grid (levels bottom to top) into `area`.
function trace(ctx, counts, columns, colour, area, full) {
  const { context, image } = bitmap(columns, LEVELS);
  for (let x = 0; x < columns; x += 1) {
    for (let level = 0; level < LEVELS; level += 1) {
      const a = intensity(counts[x * LEVELS + level], full);
      if (!a) continue;
      const i = ((LEVELS - 1 - level) * columns + x) * 4;
      image.data[i] = colour[0];
      image.data[i + 1] = colour[1];
      image.data[i + 2] = colour[2];
      image.data[i + 3] = a;
    }
  }
  context.putImageData(image, 0, 0);
  ctx.drawImage(scratch, area.x, area.y, area.width, area.height);
}

function levelGraticule(ctx, width, height) {
  ctx.strokeStyle = GRID;
  ctx.fillStyle = LABEL;
  ctx.font = "9px -apple-system, sans-serif";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  for (const [value, y] of [["1023", 0.5], ["512", Math.round(height / 2) + 0.5], ["0", height - 0.5]]) {
    ctx.beginPath();
    ctx.moveTo(AXIS, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    ctx.textBaseline = y < 1 ? "top" : y > height - 1 ? "bottom" : "middle";
    ctx.fillText(value, 0, y);
  }
  ctx.setLineDash([]);
}

export const plotArea = (width, height) => ({ x: AXIS, y: 0, width: Math.max(1, width - AXIS), height });

export function drawWaveform(ctx, width, height, picture) {
  levelGraticule(ctx, width, height);
  const counts = waveform(picture.data, picture.width, picture.height);
  trace(ctx, counts, picture.width, [225, 235, 225], plotArea(width, height), picture.height / 3);
}

export function drawParade(ctx, width, height, picture) {
  levelGraticule(ctx, width, height);
  const columns = Math.max(16, Math.round(picture.width / 2));
  const lanes = parade(picture.data, picture.width, picture.height, columns);
  const area = plotArea(width, height);
  const lane = (area.width - 8) / 3;
  const colours = [[255, 80, 80], [90, 230, 120], [100, 140, 255]];
  lanes.forEach((counts, c) => trace(ctx, counts, columns, colours[c], { x: area.x + c * (lane + 4), y: 0, width: lane, height }, picture.height / 2));
}

export function drawVectorscope(ctx, width, height, picture) {
  const side = Math.min(width, height);
  const cx = width / 2;
  const cy = height / 2;
  const radius = side / 2 - 1;
  const size = 128;
  const counts = vectorscope(picture.data, size);
  const { context, image } = bitmap(size, size);
  for (let i = 0; i < counts.length; i += 1) {
    const a = intensity(counts[i], 40);
    if (!a) continue;
    image.data.set([200, 240, 210, a], i * 4);
  }
  context.putImageData(image, 0, 0);
  ctx.drawImage(scratch, cx - radius, cy - radius, radius * 2, radius * 2);

  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    ctx.moveTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.lineTo(cx + Math.cos(a) * (radius - 4), cy + Math.sin(a) * (radius - 4));
  }
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  const skin = (-SKIN_ANGLE * Math.PI) / 180;
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(skin) * radius, cy + Math.sin(skin) * radius);
  ctx.stroke();

  ctx.fillStyle = LABEL;
  ctx.font = "11px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [letter, r, g, b] of TARGETS) {
    const [x, y] = vectorPoint(r, g, b, size);
    ctx.fillText(letter, cx - radius + (x / (size - 1)) * radius * 2, cy - radius + (y / (size - 1)) * radius * 2);
  }
  ctx.textAlign = "start";
}

export function drawHistogram(ctx, width, height, picture) {
  const bins = histogram(picture.data);
  let max = 1;
  for (const key of ["r", "g", "b", "y"]) for (let i = 1; i < LEVELS - 1; i += 1) max = Math.max(max, bins[key][i]);
  ctx.strokeStyle = GRID;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  for (const x of [0.5, Math.round(width / 2) + 0.5, width - 0.5]) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalCompositeOperation = "lighter";
  for (const [key, colour] of [["r", "rgba(255,70,70,0.55)"], ["g", "rgba(70,220,110,0.55)"], ["b", "rgba(80,120,255,0.55)"], ["y", "rgba(190,190,190,0.25)"]]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let i = 0; i < LEVELS; i += 1) ctx.lineTo((i / (LEVELS - 1)) * width, height - Math.min(1, bins[key][i] / max) * (height - 2));
    ctx.lineTo(width, height);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
}
