// Draws the matte of the Text, Pen and Brush masks on a 2D canvas (white =
// keep), in the clip's own space. Feather and expansion are baked in.
//
// Mask fields used: center [x, y] and size [sx, sy] (fractions of the clip, y
// down), rotation (degrees clockwise), feather 0..100, expansion -50..50,
//   pen:   path [x, y, inX, inY, outX, outY, ...] per anchor, closed
//   brush: strokes [{ erase, size (fraction of clip height), pts: [x, y, ...] }]
//   text:  text { content, font, bold, italic, spacing, lineSpacing, align }, zoom 1..500

export const PEN_STRIDE = 6;

export function penReady(mask) {
  return Boolean(mask.closed) && (mask.path?.length || 0) >= 3 * PEN_STRIDE;
}

export function hasMatte(mask) {
  if (mask.id === "pen") return penReady(mask);
  if (mask.id === "brush") return (mask.strokes || []).some((s) => !s.erase && s.pts?.length >= 2);
  if (mask.id === "text") return Boolean(mask.text?.content?.trim());
  return false;
}

// SVG / canvas path data of a pen mask scaled to width x height.
export function penPathData(path, width, height, closed = true) {
  const n = Math.floor((path?.length || 0) / PEN_STRIDE);
  if (!n) return "";
  const at = (i, o) => `${path[i * PEN_STRIDE + o] * width} ${path[i * PEN_STRIDE + o + 1] * height}`;
  let d = `M ${at(0, 0)}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i += 1) {
    const j = (i + 1) % n;
    d += ` C ${at(i, 4)}, ${at(j, 2)}, ${at(j, 0)}`;
  }
  return closed ? `${d} Z` : d;
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function drawMatte(mask, width, height) {
  const shape = makeCanvas(width, height);
  const ctx = shape.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  const [cx, cy] = mask.center || [0.5, 0.5];
  const [sx, sy] = mask.size || [1, 1];
  const rotation = ((mask.rotation || 0) * Math.PI) / 180;
  const grow = ((mask.expansion || 0) / 100) * height * 0.2;
  ctx.save();
  ctx.translate(cx * width, cy * height);
  ctx.rotate(rotation);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (mask.id === "text") {
    drawText(ctx, mask, width, height, grow);
    ctx.restore();
  } else {
    ctx.scale(Math.max(0.01, sx), Math.max(0.01, sy));
    ctx.translate(-width / 2, -height / 2);
    if (mask.id === "pen") {
      const path = new Path2D(penPathData(mask.path, width, height, true));
      ctx.fill(path);
      if (grow) {
        ctx.strokeStyle = grow > 0 ? "#fff" : "#000";
        ctx.lineWidth = Math.abs(grow) * 2;
        ctx.stroke(path);
      }
    } else if (mask.id === "brush") {
      for (const stroke of mask.strokes || []) {
        const pts = stroke.pts || [];
        if (pts.length < 2) continue;
        ctx.strokeStyle = stroke.erase ? "#000" : "#fff";
        ctx.lineWidth = Math.max(1, (stroke.size || 0.05) * height + (stroke.erase ? -2 : 2) * grow);
        ctx.beginPath();
        ctx.moveTo(pts[0] * width, pts[1] * height);
        if (pts.length === 2) ctx.lineTo(pts[0] * width + 0.01, pts[1] * height);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * width, pts[i + 1] * height);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Text feathers relative to its letter size so the words stay readable.
  const softness = mask.id === "text" ? textMaskLayout(mask, height).px * 0.25 : height * 0.12;
  const blur = ((mask.feather || 0) / 100) * softness;
  if (blur < 0.4) return shape;
  const out = makeCanvas(width, height);
  const o = out.getContext("2d");
  o.fillStyle = "#000";
  o.fillRect(0, 0, width, height);
  o.filter = `blur(${blur}px)`;
  o.drawImage(shape, 0, 0);
  return out;
}

export function textMaskFont(text, px) {
  return `${text?.italic ? "italic " : ""}${text?.bold === false ? 400 : 700} ${px}px ${text?.font || "Helvetica Neue"}, sans-serif`;
}

export function textMaskLayout(mask, height) {
  const text = mask.text || {};
  const px = height * 0.22 * ((mask.zoom || 100) / 100);
  const lines = String(text.content || "").split("\n");
  const lineHeight = px * (1.2 + (text.lineSpacing || 0) / 100);
  return { px, lines, lineHeight, spacing: ((text.spacing || 0) / 100) * px };
}

function drawText(ctx, mask, width, height, grow) {
  const text = mask.text || {};
  const { px, lines, lineHeight, spacing } = textMaskLayout(mask, height);
  ctx.font = textMaskFont(text, px);
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.textBaseline = "middle";
  const widths = lines.map((line) => ctx.measureText(line).width);
  const block = Math.max(1, ...widths);
  lines.forEach((line, i) => {
    const align = text.align || "center";
    const x = align === "left" ? -block / 2 : align === "right" ? block / 2 - widths[i] : -widths[i] / 2;
    const y = (i - (lines.length - 1) / 2) * lineHeight;
    ctx.fillText(line, x, y);
    if (grow > 0) {
      ctx.lineWidth = grow * 2;
      ctx.strokeText(line, x, y);
    }
  });
}
