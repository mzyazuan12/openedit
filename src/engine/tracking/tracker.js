// Template tracker on gray frames: normalised cross-correlation with a scale
// search, velocity prediction and a slowly updated template that stays
// anchored to the first one.
//
// frames: { count, width, height, get(index) → Uint8Array (or a promise) }
// box:    { cx, cy, w, h } in frame pixels, on frame `start`

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TEMPLATE_MAX = 40;
const LOST_BELOW = 0.5;

// ------------------------------------------------------------- image pyramid
function half({ data, width, height }) {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = 2 * y * width + 2 * x;
      out[y * w + x] = (data[i] + data[i + 1] + data[i + width] + data[i + width + 1] + 2) >> 2;
    }
  }
  return { data: out, width: w, height: h };
}

function levelImage(data, width, height, level) {
  let image = { data, width, height };
  for (let i = 0; i < level && image.width > 8 && image.height > 8; i += 1) image = half(image);
  image.factor = width / image.width;
  return image;
}

// ------------------------------------------------------------- sampling
// Samples a tw × th grid centred on (cx, cy) with `dx`, `dy` frame pixels
// between samples.
function sample(image, cx, cy, dx, dy, tw, th, out) {
  const { data, width, height, factor } = image;
  let k = 0;
  for (let v = 0; v < th; v += 1) {
    const y = clamp((cy + (v - (th - 1) / 2) * dy) / factor - 0.5, 0, height - 1.001);
    const y0 = y | 0;
    const fy = y - y0;
    for (let u = 0; u < tw; u += 1) {
      const x = clamp((cx + (u - (tw - 1) / 2) * dx) / factor - 0.5, 0, width - 1.001);
      const x0 = x | 0;
      const fx = x - x0;
      const i = y0 * width + x0;
      const top = data[i] + (data[i + 1] - data[i]) * fx;
      const bottom = data[i + width] + (data[i + width + 1] - data[i + width]) * fx;
      out[k++] = top + (bottom - top) * fy;
    }
  }
  return out;
}

// Zero-mean template and its energy.
function prepare(values) {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length;
  const t = Float32Array.from(values, (v) => v - mean);
  let energy = 0;
  for (const v of t) energy += v * v;
  return { t, energy };
}

function correlate(patch, template) {
  const { t, energy } = template;
  let sum = 0;
  let squares = 0;
  let dot = 0;
  for (let i = 0; i < t.length; i += 1) {
    const a = patch[i];
    sum += a;
    squares += a * a;
    dot += a * t[i];
  }
  const variance = squares - (sum * sum) / t.length;
  return variance > 1e-3 ? dot / Math.sqrt(variance * energy) : 0;
}

// Peak of the parabola through three equally spaced scores, in steps.
const vertex = (left, mid, right) => {
  const d = left - 2 * mid + right;
  return d < -1e-9 ? clamp((0.5 * (left - right)) / d, -0.5, 0.5) : 0;
};

function createMatcher(frames, box) {
  const factor = Math.min(1, TEMPLATE_MAX / Math.max(box.w, box.h));
  const tw = Math.max(8, Math.round(box.w * factor));
  const th = Math.max(8, Math.round(box.h * factor));
  const dx = box.w / tw;
  const dy = box.h / th;
  const level = Math.max(0, Math.floor(Math.log2(Math.max(dx, dy))));
  const patch = new Float32Array(tw * th);
  const image = (data) => levelImage(data, frames.width, frames.height, level);
  const cut = (img, x, y, s) => sample(img, x, y, dx * s, dy * s, tw, th, patch);
  return { tw, th, dx, dy, image, cut };
}

// Finds the template near (x, y) at about `scale`.
function search(matcher, img, templates, x, y, scale, radius, searchScale) {
  const score = (px, py, s) => {
    const patch = matcher.cut(img, px, py, s);
    let best = -1;
    for (const template of templates) best = Math.max(best, correlate(patch, template));
    return best;
  };

  const stride = Math.max(1, Math.min(matcher.dx, matcher.dy) * 1.5);
  const candidates = [];
  const steps = Math.ceil(radius / stride);
  for (let j = -steps; j <= steps; j += 1) {
    for (let i = -steps; i <= steps; i += 1) {
      const px = x + i * stride;
      const py = y + j * stride;
      // A slight preference for the predicted spot breaks ties.
      const value = score(px, py, scale) - 0.01 * (Math.hypot(i, j) / (steps * 1.5 || 1));
      if (candidates.length < 4 || value > candidates[candidates.length - 1].value) {
        candidates.push({ x: px, y: py, value });
        candidates.sort((a, b) => b.value - a.value);
        if (candidates.length > 4) candidates.pop();
      }
    }
  }

  const scales = searchScale ? [scale * 0.95, scale, scale * 1.05] : [scale];
  let best = { x, y, s: scale, value: -2 };
  for (const candidate of candidates) {
    let at = { x: candidate.x, y: candidate.y, s: scale, value: score(candidate.x, candidate.y, scale) };
    // Refine position and scale with halving steps.
    for (let step = stride / 2; step >= 0.4; step /= 2) {
      const from = at;
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          const value = score(from.x + i * step, from.y + j * step, from.s);
          if (value > at.value) at = { x: from.x + i * step, y: from.y + j * step, s: from.s, value };
        }
      }
    }
    if (at.value > best.value) best = at;
  }

  if (scales.length > 1) {
    const at = best;
    for (const s of scales) {
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          // Changing size has to earn its keep, or noise makes it wander.
          const value = score(at.x + i * 0.5, at.y + j * 0.5, s) - (s === at.s ? 0 : 0.003);
          if (value > best.value) best = { x: at.x + i * 0.5, y: at.y + j * 0.5, s, value };
        }
      }
    }
  }

  const h = 0.5;
  const mid = score(best.x, best.y, best.s);
  const px = best.x + h * vertex(score(best.x - h, best.y, best.s), mid, score(best.x + h, best.y, best.s));
  const py = best.y + h * vertex(score(best.x, best.y - h, best.s), mid, score(best.x, best.y + h, best.s));
  return { x: px, y: py, s: best.s, score: mid };
}

const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

function checkCancelled(signal) {
  if (!signal?.aborted) return;
  const error = new Error("Cancelled");
  error.cancelled = true;
  throw error;
}

// Returns [{ index, cx, cy, w, h, score, lost }] in frame order.
export async function trackBox({ frames, start = 0, box, direction = "both", scale = true, signal, onProgress }) {
  const first = clamp(Math.round(start), 0, frames.count - 1);
  const matcher = createMatcher(frames, box);
  const firstImage = matcher.image(await frames.get(first));
  const original = prepare(matcher.cut(firstImage, box.cx, box.cy, 1));
  if (original.energy / original.t.length < 20) throw new Error("Select an area with more detail to track.");

  const results = [{ index: first, cx: box.cx, cy: box.cy, w: box.w, h: box.h, score: 1, lost: false }];
  const forward = direction === "backward" ? 0 : frames.count - 1 - first;
  const backward = direction === "forward" ? 0 : first;
  const total = forward + backward;
  let done = 0;

  for (const [step, length] of [[1, forward], [-1, backward]]) {
    let x = box.cx;
    let y = box.cy;
    let s = 1;
    let vx = 0;
    let vy = 0;
    let missed = 0;
    let recent = null;
    for (let n = 1; n <= length; n += 1) {
      checkCancelled(signal);
      const index = first + step * n;
      const img = matcher.image(await frames.get(index));
      const base = clamp(0.4 * Math.max(box.w, box.h) * s + 6, 10, 40);
      const radius = Math.min(96, base * (1 + missed * 0.5));
      const found = search(matcher, img, recent ? [original, recent] : [original], x + vx, y + vy, s, radius, scale);
      const lost = found.score < LOST_BELOW;
      if (lost) {
        // Hold the last good position and widen the search.
        missed += 1;
        vx = 0;
        vy = 0;
      } else {
        vx = missed ? 0 : 0.6 * (found.x - x) + 0.4 * vx;
        vy = missed ? 0 : 0.6 * (found.y - y) + 0.4 * vy;
        x = found.x;
        y = found.y;
        s = clamp(found.s, 0.25, 4);
        missed = 0;
        if (found.score > 0.75) {
          // Blend of the first look and the current one.
          const now = matcher.cut(img, x, y, s);
          const mean = now.reduce((a, b) => a + b, 0) / now.length;
          const current = prepare(now);
          const scaleTo = Math.sqrt(original.energy / (current.energy || 1));
          recent = prepare(Float32Array.from(now, (v, i) => 0.4 * original.t[i] + 0.6 * (v - mean) * scaleTo));
        }
      }
      results.push({ index, cx: x, cy: y, w: box.w * s, h: box.h * s, score: found.score, lost });
      done += 1;
      onProgress?.(done / total);
      if (done % 4 === 0) await yieldToUi();
    }
  }
  return results.sort((a, b) => a.index - b.index);
}

// Moving average over positions and sizes.
export function smoothResults(results, radius = 1) {
  if (radius < 1) return results;
  return results.map((r, i) => {
    const from = Math.max(0, i - radius);
    const to = Math.min(results.length - 1, i + radius);
    // Symmetric window, so the ends do not drift inwards.
    const half = Math.min(i - from, to - i);
    const out = { ...r };
    for (const key of ["cx", "cy", "w", "h"]) {
      let sum = 0;
      for (let k = i - half; k <= i + half; k += 1) sum += results[k][key];
      out[key] = sum / (2 * half + 1);
    }
    return out;
  });
}
