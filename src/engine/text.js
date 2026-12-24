// Text, caption and sticker rendering to a 2D canvas that the compositor
// uploads as a texture. Sizes are in project pixels; `scale` converts to
// preview pixels so text stays sharp at any preview size.
//
// Text material: { text, style } where style is
//   font, size (px at a 1080-pixel-high canvas), color, bold, italic,
//   underline, align (left|center|right), letterSpacing (px), lineHeight
//   (multiple), case (none|upper|lower), stroke { color, width },
//   shadow { color, blur, distance, angle, opacity },
//   background { color, opacity, radius, padding }, glow { color, size },
//   highlight (word-by-word caption colour), maxWidth (fraction of canvas)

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

const cache = new Map();

function hexToRgba(hex, alpha = 1) {
  const value = String(hex || "#000").replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value.padEnd(6, "0");
  const n = parseInt(full.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function wrapLines(ctx, text, maxWidth, letterSpacing) {
  const out = [];
  for (const paragraph of String(text).split("\n")) {
    const words = paragraph.split(/(\s+)/);
    let line = "";
    for (const word of words) {
      const candidate = line + word;
      const width = ctx.measureText(candidate).width + letterSpacing * candidate.length;
      if (width > maxWidth && line.trim()) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else {
        line = candidate;
      }
    }
    out.push(line);
  }
  return out;
}

// Returns { canvas, width, height } in preview pixels for a text/sticker
// layer. `reveal` (0..1) shows only the first part of the characters
// (typewriter animations); `activeWord` highlights one word for captions.
export function renderText(layer, scale, { canvasWidth = 1920, canvasHeight = 1080 } = {}) {
  const material = layer.material;
  if (material.kind === "sticker") return renderSticker(material, scale, canvasHeight);
  const style = { ...DEFAULT_TEXT_STYLE, ...(material.style || {}), ...(layer.segment.style || {}) };
  const raw = layer.segment.text ?? material.text ?? "";
  let text = style.case === "upper" ? raw.toUpperCase() : style.case === "lower" ? raw.toLowerCase() : style.case === "title" ? raw.replace(/\b\w/g, (c) => c.toUpperCase()) : raw;
  const reveal = layer.segment.typewriter ? Math.min(1, layer.progress * 3) : 1;
  if (reveal < 1) text = text.slice(0, Math.ceil(text.length * reveal));
  const activeWord = layer.segment.words ? wordAt(layer.segment.words, layer.local) : -1;
  const key = JSON.stringify([text, style, scale, canvasWidth, canvasHeight, activeWord]);
  const hit = cache.get(key);
  if (hit) return hit;

  const px = style.size * (canvasHeight / 1080) * scale;
  const font = `${style.italic ? "italic " : ""}${style.bold ? "700 " : "400 "}${px}px ${style.font}`;
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = font;
  const spacing = style.letterSpacing * scale;
  const lines = wrapLines(measure, text || " ", canvasWidth * scale * (style.maxWidth || 0.9), spacing);
  const lineHeight = px * style.lineHeight;
  const widths = lines.map((line) => measure.measureText(line).width + spacing * Math.max(0, line.length - 1));
  const textWidth = Math.max(1, ...widths);
  const strokeW = style.stroke ? style.stroke.width * scale : 0;
  const shadow = style.shadow;
  const glow = style.glow ? style.glow.size * scale : 0;
  const padBg = style.background ? (style.background.padding ?? 16) * scale : 0;
  const margin = Math.ceil(strokeW + glow + (shadow ? ((shadow.blur ?? 8) + (shadow.distance ?? 4)) * scale : 0) + padBg + 4);
  const width = Math.ceil(textWidth + margin * 2);
  const height = Math.ceil(lineHeight * lines.length + margin * 2);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.font = font;
  ctx.textBaseline = "middle";
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;

  const xFor = (lineWidth) => (style.align === "left" ? margin : style.align === "right" ? width - margin - lineWidth : (width - lineWidth) / 2);

  if (style.background && style.background.opacity !== 0) {
    ctx.fillStyle = hexToRgba(style.background.color || "#000000", style.background.opacity ?? 1);
    const r = (style.background.radius ?? 8) * scale;
    lines.forEach((line, i) => {
      const lw = widths[i];
      const x = xFor(lw) - padBg;
      const y = margin + i * lineHeight - padBg / 2;
      roundRect(ctx, x, y, lw + padBg * 2, lineHeight + padBg, r);
      ctx.fill();
    });
  }

  let wordIndex = 0;
  lines.forEach((line, i) => {
    const y = margin + i * lineHeight + lineHeight / 2;
    const x = xFor(widths[i]);
    ctx.save();
    if (shadow) {
      const angle = ((shadow.angle ?? 45) * Math.PI) / 180;
      ctx.shadowColor = hexToRgba(shadow.color || "#000000", shadow.opacity ?? 0.6);
      ctx.shadowBlur = (shadow.blur ?? 8) * scale;
      ctx.shadowOffsetX = Math.cos(angle) * (shadow.distance ?? 4) * scale;
      ctx.shadowOffsetY = Math.sin(angle) * (shadow.distance ?? 4) * scale;
    }
    if (glow) {
      ctx.shadowColor = style.glow.color || style.color;
      ctx.shadowBlur = glow;
    }
    if (strokeW > 0) {
      ctx.lineJoin = "round";
      ctx.lineWidth = strokeW * 2;
      ctx.strokeStyle = style.stroke.color || "#000000";
      ctx.strokeText(line, x, y);
      ctx.shadowColor = "transparent";
    }
    if (activeWord >= 0 && style.highlight) {
      // Caption karaoke: draw word by word, highlighting the spoken one.
      let cursor = x;
      for (const part of line.split(/(\s+)/)) {
        const isWord = part.trim().length > 0;
        ctx.fillStyle = isWord && wordIndex === activeWord ? style.highlight : style.color;
        ctx.fillText(part, cursor, y);
        cursor += ctx.measureText(part).width + spacing * part.length;
        if (isWord) wordIndex += 1;
      }
    } else {
      ctx.fillStyle = style.color;
      ctx.fillText(line, x, y);
    }
    ctx.restore();
    if (style.underline) {
      ctx.fillStyle = style.color;
      ctx.fillRect(x, y + px * 0.45, widths[i], Math.max(1, px * 0.06));
    }
  });

  const result = { canvas, width, height };
  cache.set(key, result);
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return result;
}

function wordAt(words, local) {
  for (let i = 0; i < words.length; i += 1) if (local >= words[i].start && local < words[i].end) return i;
  return -1;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const imageCache = new Map();

// Stickers: an emoji (`emoji`), an SVG/PNG (`src`), or a drawn shape
// (`shape`: rect|circle|triangle|star|heart|arrow with `color`).
function renderSticker(material, scale, canvasHeight) {
  const base = Math.round(canvasHeight * 0.25 * scale);
  const key = JSON.stringify(["sticker", material.id, material.emoji, material.src, material.shape, material.color, base]);
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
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
      image.src = material.src;
      imageCache.set(material.src, image);
    }
    if (!image.complete || !image.naturalWidth) return null;
    const ratio = image.naturalWidth / image.naturalHeight;
    canvas.width = ratio >= 1 ? base : Math.round(base * ratio);
    canvas.height = ratio >= 1 ? Math.round(base / ratio) : base;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  } else if (material.shape) {
    drawShape(ctx, material.shape, base, material.color || "#ffffff");
  }
  const result = { canvas, width: canvas.width, height: canvas.height };
  cache.set(key, result);
  return result;
}

function drawShape(ctx, shape, size, color) {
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
