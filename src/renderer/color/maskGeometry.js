// Outline geometry and coordinate maps for the mask editor on the player.
// "Frame" space is the clip's own box in CSS pixels, origin top left, y down.

const rad = (deg) => (deg * Math.PI) / 180;

export function rotate([x, y], degrees) {
  const c = Math.cos(rad(degrees));
  const s = Math.sin(rad(degrees));
  return [x * c - y * s, x * s + y * c];
}

// Player coordinates <-> frame coordinates. `box` is { cx, cy, width, height,
// rotation, flipH, flipV }.
export function toFrame(box, [px, py]) {
  let [x, y] = rotate([px - box.cx, py - box.cy], -box.rotation);
  if (box.flipH) x = -x;
  if (box.flipV) y = -y;
  return [x + box.width / 2, y + box.height / 2];
}

export function fromFrame(box, [fx, fy]) {
  let x = fx - box.width / 2;
  let y = fy - box.height / 2;
  if (box.flipH) x = -x;
  if (box.flipV) y = -y;
  const [rx, ry] = rotate([x, y], box.rotation);
  return [box.cx + rx, box.cy + ry];
}

// A point given in the mask's own axes (pixels from its centre) <-> frame.
export function maskToFrame(mask, width, height, [dx, dy]) {
  const [x, y] = rotate([dx, dy], mask.rotation || 0);
  return [mask.center[0] * width + x, mask.center[1] * height + y];
}

export function frameToMask(mask, width, height, [fx, fy]) {
  return rotate([fx - mask.center[0] * width, fy - mask.center[1] * height], -(mask.rotation || 0));
}

// Pen and brush points are stored in the untransformed clip (see _matte.js).
export function pointToFrame(mask, width, height, [u, v]) {
  return maskToFrame(mask, width, height, [(u - 0.5) * width * mask.size[0], (v - 0.5) * height * mask.size[1]]);
}

export function frameToPoint(mask, width, height, point) {
  const [dx, dy] = frameToMask(mask, width, height, point);
  return [dx / (width * Math.max(0.01, mask.size[0])) + 0.5, dy / (height * Math.max(0.01, mask.size[1])) + 0.5];
}

const poly = (points, close = true) => `M ${points.map((p) => p.join(" ")).join(" L ")}${close ? " Z" : ""}`;

// SVG path data of a shape mask, in the mask's own axes (centre at 0,0).
export function outlinePath(mask, width, height) {
  const w = mask.size[0] * width;
  const h = mask.size[1] * height;
  const rx = w / 2;
  const ry = h / 2;
  const long = 2 * Math.hypot(width, height);
  const line = (y) => `M ${-long} ${y} L ${long} ${y}`;
  switch (mask.id) {
    case "linear":
      return line(0);
    case "mirror":
      return `${line(-ry)} ${line(ry)}`;
    case "filmstrip": {
      const inner = ((mask.params?.gap ?? 20) / 200) * height;
      return [line(-inner - ry), line(-inner), line(inner), line(inner + ry)].join(" ");
    }
    case "circle":
      return `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0 Z`;
    case "rectangle": {
      const r = ((mask.params?.radius || 0) / 100) * Math.min(rx, ry);
      return `M ${-rx + r} ${-ry} H ${rx - r} Q ${rx} ${-ry} ${rx} ${-ry + r} V ${ry - r} Q ${rx} ${ry} ${rx - r} ${ry} H ${-rx + r} Q ${-rx} ${ry} ${-rx} ${ry - r} V ${-ry + r} Q ${-rx} ${-ry} ${-rx + r} ${-ry} Z`;
    }
    case "star": {
      const n = Math.round(mask.params?.points || 5);
      const inner = (mask.params?.inner ?? 45) / 100;
      return poly(Array.from({ length: n * 2 }, (_, i) => {
        const a = (i * Math.PI) / n;
        const r = i % 2 ? inner : 1;
        return [Math.sin(a) * r * rx, -Math.cos(a) * r * ry];
      }));
    }
    case "heart": {
      const at = (qx, qy) => [(qx / 0.86) * rx, (-(qy - 0.03) / 0.86) * ry];
      const points = [at(0, -0.8071)];
      // Right lobe then left lobe, each a half circle of radius 0.5.
      for (const side of [1, -1]) {
        for (let i = 0; i <= 16; i += 1) {
          const a = side === 1 ? -Math.PI / 4 + (Math.PI * i) / 16 : Math.PI / 4 + (Math.PI * i) / 16;
          points.push(at(side * 0.35355 + Math.cos(a) * 0.5, 0.25355 + Math.sin(a) * 0.5));
        }
      }
      return poly(points);
    }
    default:
      return poly([[-rx, -ry], [rx, -ry], [rx, ry], [-rx, ry]]);
  }
}
