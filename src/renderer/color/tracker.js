// Template tracking for "Track mask": follows the pixels under the mask from
// frame to frame by normalised cross-correlation.

export function toGray(rgba, width, height) {
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i += 1) out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return out;
}

// Cuts a tw x th patch centred on (cx, cy), clamped to the image edges.
export function patchAt(image, width, height, cx, cy, tw, th) {
  const out = new Float32Array(tw * th);
  const x0 = Math.round(cx - tw / 2);
  const y0 = Math.round(cy - th / 2);
  for (let y = 0; y < th; y += 1) {
    const sy = Math.min(height - 1, Math.max(0, y0 + y));
    for (let x = 0; x < tw; x += 1) out[y * tw + x] = image[sy * width + Math.min(width - 1, Math.max(0, x0 + x))];
  }
  return out;
}

function correlation(a, b) {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i += 1) {
    ma += a[i];
    mb += b[i];
  }
  ma /= a.length;
  mb /= b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa > 1e-6 && bb > 1e-6 ? ab / Math.sqrt(aa * bb) : 0;
}

// Best position of `template` within `radius` pixels of (cx, cy).
export function findPatch(image, width, height, template, tw, th, cx, cy, radius) {
  const startX = Math.round(cx);
  const startY = Math.round(cy);
  let best = { x: cx, y: cy, score: correlation(template, patchAt(image, width, height, cx, cy, tw, th)) };
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = startX + dx;
      const y = startY + dy;
      if (x < 0 || y < 0 || x > width || y > height) continue;
      const score = correlation(template, patchAt(image, width, height, x, y, tw, th));
      if (score > best.score + 1e-4) best = { x, y, score };
    }
  }
  return best;
}
