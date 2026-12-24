// The maths of the boxes drawn over the player. All sizes are CSS pixels in
// the viewport, except where noted. Covered by test/export-player.test.mjs.

import { applyKeyframes, setKey } from "../../engine/keyframes.js";

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 4;

// Canvas rectangle for a viewport, zoom (1 = fit) and pan offset from centre.
export function canvasRect(viewWidth, viewHeight, canvas, zoom = 1, pan = { x: 0, y: 0 }) {
  const fit = Math.min(viewWidth / canvas.width, viewHeight / canvas.height);
  const width = Math.max(2, canvas.width * fit * zoom);
  const height = Math.max(2, canvas.height * fit * zoom);
  const limit = clampPan(pan, viewWidth, viewHeight, width, height);
  return { left: (viewWidth - width) / 2 + limit.x, top: (viewHeight - height) / 2 + limit.y, width, height };
}

// The picture can be dragged until its edge reaches the viewport's edge.
export function clampPan(pan, viewWidth, viewHeight, width, height) {
  const x = Math.max(0, (width - viewWidth) / 2);
  const y = Math.max(0, (height - viewHeight) / 2);
  return { x: Math.max(-x, Math.min(x, pan.x)) || 0, y: Math.max(-y, Math.min(y, pan.y)) || 0 };
}

// Slider steps of 10%, with a detent at 100%.
export function snapZoom(percent) {
  const clamped = Math.max(ZOOM_MIN * 100, Math.min(ZOOM_MAX * 100, percent));
  return Math.abs(clamped - 100) <= 5 ? 1 : Math.round(clamped) / 100;
}

// The box of a clip on screen. `natural` is the clip's picture size in project
// pixels at scale 1.
export function clipBox(segment, natural, canvas, rect, local) {
  const t = applyKeyframes(segment, local).transform || {};
  const k = rect.width / canvas.width;
  // The visible box of a text can sit off its own centre (glow, shadow, curve).
  const dx = (natural[2] || 0) * (t.scale ?? 1) * (t.scaleX ?? 1) * k * (t.flipH ? -1 : 1);
  const dy = (natural[3] || 0) * (t.scale ?? 1) * (t.scaleY ?? 1) * k * (t.flipV ? -1 : 1);
  const turn = ((t.rotation || 0) * Math.PI) / 180;
  const ox = dx * Math.cos(turn) - dy * Math.sin(turn);
  const oy = dx * Math.sin(turn) + dy * Math.cos(turn);
  return {
    cx: rect.left + rect.width / 2 + (t.x || 0) * (rect.width / 2) + ox,
    cy: rect.top + rect.height / 2 + (t.y || 0) * (rect.height / 2) + oy,
    ox,
    oy,
    width: natural[0] * (t.scale ?? 1) * (t.scaleX ?? 1) * k,
    height: natural[1] * (t.scale ?? 1) * (t.scaleY ?? 1) * k,
    rotation: t.rotation || 0,
  };
}

// Size at scale 1 of a video or image clip: fitted inside the canvas.
export function fittedSize(material, segment, canvas) {
  const w = (material.width || 16) * (segment.crop?.w || 1);
  const h = (material.height || 9) * (segment.crop?.h || 1);
  const base = Math.min(canvas.width / w, canvas.height / h);
  return [w * base, h * base];
}

export function insideBox(box, x, y) {
  const a = (-box.rotation * Math.PI) / 180;
  const dx = x - box.cx;
  const dy = y - box.cy;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(u) <= box.width / 2 && Math.abs(v) <= box.height / 2;
}

// Half the size of the upright rectangle around a rotated box.
export function halfExtent(box) {
  const a = (box.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return [(box.width * c + box.height * s) / 2, (box.width * s + box.height * c) / 2];
}

// Snaps a moved box's centre so its centre or edges meet the canvas edges or
// centre lines within `distance` pixels. Returns the centre and guide lines.
export function snapMove(box, rect, distance = 5) {
  const [hw, hh] = halfExtent(box);
  const axis = (centre, half, start, size) => {
    const lines = [start + size / 2, start, start + size];
    let best = null;
    for (const line of lines) {
      for (const offset of [0, -half, half]) {
        const delta = line - (centre + offset);
        if (Math.abs(delta) <= distance && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, line };
      }
    }
    return best ? [centre + best.delta, best.line] : [centre, null];
  };
  const [cx, gx] = axis(box.cx, hw, rect.left, rect.width);
  const [cy, gy] = axis(box.cy, hh, rect.top, rect.height);
  return { cx, cy, guideX: gx, guideY: gy };
}

// Rotation sticks to the cardinal angles within 4 degrees.
export function snapAngle(degrees, distance = 4) {
  const near = Math.round(degrees / 90) * 90;
  return Math.abs(degrees - near) <= distance ? near : Math.round(degrees * 10) / 10;
}

// A segment patch writing transform values, adding a keyframe at `local` for
// properties that are already animated.
export function transformPatch(segment, values, local) {
  const transform = {};
  let keyframes = segment.keyframes;
  let keyed = false;
  for (const [key, value] of Object.entries(values)) {
    const path = `transform.${key}`;
    if (keyframes?.[path]?.length) {
      keyframes = setKey(keyframes, path, local, value);
      keyed = true;
    } else transform[key] = value;
  }
  const patch = {};
  if (Object.keys(transform).length) patch.transform = transform;
  if (keyed) patch.keyframes = keyframes;
  return patch;
}
