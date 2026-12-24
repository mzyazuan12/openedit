// Where a clip's picture lands on the canvas, matching the compositor: crop,
// "contain" fit, scale, flips, clockwise rotation, position in half-canvas
// units with y down.

import { applyKeyframes } from "../keyframes.js";

export function clipGeometry(canvas, segment, material, local = 0) {
  const at = applyKeyframes(segment, local);
  const t = at.transform || {};
  const crop = at.crop || { x: 0, y: 0, w: 1, h: 1 };
  const naturalW = (material?.width || canvas.width) * (crop.w || 1);
  const naturalH = (material?.height || canvas.height) * (crop.h || 1);
  const base = Math.min(canvas.width / naturalW, canvas.height / naturalH);
  const scale = t.scale ?? 1;
  return {
    cx: canvas.width / 2 + (t.x || 0) * (canvas.width / 2),
    cy: canvas.height / 2 + (t.y || 0) * (canvas.height / 2),
    width: naturalW * base * scale * (t.scaleX ?? 1),
    height: naturalH * base * scale * (t.scaleY ?? 1),
    rotation: ((t.rotation || 0) * Math.PI) / 180,
    flipH: t.flipH ? -1 : 1,
    flipV: t.flipV ? -1 : 1,
    scale,
    crop,
  };
}

// (u, v): 0..1 of the whole source frame → canvas pixels.
export function sourceToCanvas(geometry, u, v) {
  const { crop } = geometry;
  const x = ((u - crop.x) / crop.w - 0.5) * geometry.width * geometry.flipH;
  const y = ((v - crop.y) / crop.h - 0.5) * geometry.height * geometry.flipV;
  const c = Math.cos(geometry.rotation);
  const s = Math.sin(geometry.rotation);
  return { x: geometry.cx + c * x - s * y, y: geometry.cy + s * x + c * y };
}

export function canvasToSource(geometry, px, py) {
  const dx = px - geometry.cx;
  const dy = py - geometry.cy;
  const c = Math.cos(geometry.rotation);
  const s = Math.sin(geometry.rotation);
  const x = c * dx + s * dy;
  const y = -s * dx + c * dy;
  const { crop } = geometry;
  return {
    u: crop.x + ((x * geometry.flipH) / geometry.width + 0.5) * crop.w,
    v: crop.y + ((y * geometry.flipV) / geometry.height + 0.5) * crop.h,
  };
}

// A box drawn on the canvas → a box on the source frame (all 0..1).
export function canvasBoxToSource(geometry, box) {
  const centre = canvasToSource(geometry, box.x + box.w / 2, box.y + box.h / 2);
  // A box drawn over a rotated clip keeps its on-screen size.
  const turned = Math.abs(Math.sin(geometry.rotation)) > Math.SQRT1_2;
  const w = turned ? box.h : box.w;
  const h = turned ? box.w : box.h;
  return { u: centre.u, v: centre.v, w: (w / geometry.width) * geometry.crop.w, h: (h / geometry.height) * geometry.crop.h };
}

export const canvasToTransform = (canvas, x, y) => ({ x: (x - canvas.width / 2) / (canvas.width / 2), y: (y - canvas.height / 2) / (canvas.height / 2) });
