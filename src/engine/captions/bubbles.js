// Text bubbles: speech and callout frames drawn with canvas paths around the
// text box. `pad` is the room between text and frame in em; `tail` is how far
// the shape reaches past the frame.

function rounded(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function paint(ctx, style, path) {
  ctx.beginPath();
  path();
  ctx.fillStyle = style.color;
  ctx.fill();
  if (style.line && style.lineWidth > 0) {
    ctx.strokeStyle = style.line;
    ctx.lineWidth = style.lineWidth;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

const bubble = (id, name, pad, tail, draw, defaults = {}) => ({ id, name, pad, tail, draw, color: "#ffffff", textColor: "#111111", line: "#111111", ...defaults });

export const BUBBLES = [
  bubble("speech", "Speech", { x: 0.55, y: 0.3 }, 0.7, (ctx, b, s) => {
    paint(ctx, s, () => rounded(ctx, b.x, b.y, b.w, b.h, s.px * 0.45));
    paint(ctx, s, () => {
      ctx.moveTo(b.x + b.w * 0.18, b.y + b.h - 1);
      ctx.lineTo(b.x + b.w * 0.14, b.y + b.h + s.px * 0.62);
      ctx.lineTo(b.x + b.w * 0.34, b.y + b.h - 1);
    });
  }),
  bubble("oval", "Oval", { x: 1.1, y: 0.75 }, 0.7, (ctx, b, s) => {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    paint(ctx, s, () => ctx.ellipse(cx, cy, b.w / 2, b.h / 2, 0, 0, Math.PI * 2));
    paint(ctx, s, () => {
      ctx.moveTo(cx + b.w * 0.14, b.y + b.h * 0.95);
      ctx.lineTo(cx + b.w * 0.28, b.y + b.h + s.px * 0.55);
      ctx.lineTo(cx + b.w * 0.27, b.y + b.h * 0.89);
    });
  }),
  bubble("thought", "Thought", { x: 1.0, y: 0.7 }, 0.9, (ctx, b, s) => {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const bumps = 14;
    paint(ctx, s, () => {
      for (let i = 0; i <= bumps; i += 1) {
        const a = (i / bumps) * Math.PI * 2;
        const x = cx + Math.cos(a) * b.w * 0.47;
        const y = cy + Math.sin(a) * b.h * 0.46;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const m = a - Math.PI / bumps;
          ctx.quadraticCurveTo(cx + Math.cos(m) * b.w * 0.58, cy + Math.sin(m) * b.h * 0.6, x, y);
        }
      }
    });
    paint(ctx, s, () => ctx.arc(b.x + b.w * 0.2, b.y + b.h + s.px * 0.28, s.px * 0.2, 0, Math.PI * 2));
    paint(ctx, s, () => ctx.arc(b.x + b.w * 0.1, b.y + b.h + s.px * 0.68, s.px * 0.12, 0, Math.PI * 2));
  }),
  bubble("shout", "Shout", { x: 1.2, y: 0.85 }, 0.6, (ctx, b, s) => {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    paint(ctx, s, () => {
      const spikes = 18;
      for (let i = 0; i < spikes * 2; i += 1) {
        const a = (i / (spikes * 2)) * Math.PI * 2;
        const k = i % 2 === 0 ? 0.62 + (i % 4 === 0 ? 0.05 : 0) : 0.47;
        const x = cx + Math.cos(a) * b.w * k;
        const y = cy + Math.sin(a) * b.h * k;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
    });
  }, { color: "#ffde00" }),
  bubble("callout", "Callout", { x: 0.45, y: 0.25 }, 1.1, (ctx, b, s) => {
    paint(ctx, s, () => ctx.rect(b.x, b.y, b.w, b.h));
    ctx.beginPath();
    ctx.moveTo(b.x + b.w * 0.25, b.y + b.h);
    ctx.lineTo(b.x + b.w * 0.12, b.y + b.h + s.px * 0.9);
    ctx.strokeStyle = s.line || s.color;
    ctx.lineWidth = Math.max(2, s.px * 0.07);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x + b.w * 0.12, b.y + b.h + s.px * 0.9, s.px * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = s.line || s.color;
    ctx.fill();
  }),
  bubble("banner", "Ribbon", { x: 1.0, y: 0.25 }, 0.6, (ctx, b, s) => {
    const fold = s.px * 0.6;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? b.x : b.x + b.w;
      paint(ctx, { ...s, color: s.line || "#b5202f" }, () => {
        ctx.moveTo(edge - side * s.px * 0.3, b.y + b.h * 0.25);
        ctx.lineTo(edge + side * fold, b.y + b.h * 0.25);
        ctx.lineTo(edge + side * fold * 0.5, b.y + b.h * 0.75);
        ctx.lineTo(edge + side * fold, b.y + b.h * 1.25);
        ctx.lineTo(edge - side * s.px * 0.3, b.y + b.h * 1.25);
        ctx.closePath();
      });
    }
    paint(ctx, { ...s, lineWidth: 0 }, () => ctx.rect(b.x, b.y, b.w, b.h));
  }, { color: "#e5383b", textColor: "#ffffff", line: "#9d1b28" }),
  bubble("tag", "Tag", { x: 0.9, y: 0.25 }, 0.3, (ctx, b, s) => {
    paint(ctx, s, () => {
      const notch = b.h / 2;
      ctx.moveTo(b.x + notch, b.y);
      ctx.lineTo(b.x + b.w, b.y);
      ctx.lineTo(b.x + b.w, b.y + b.h);
      ctx.lineTo(b.x + notch, b.y + b.h);
      ctx.lineTo(b.x, b.y + b.h / 2);
      ctx.closePath();
    });
    paint(ctx, { ...s, color: s.line || "#111111", lineWidth: 0 }, () => ctx.arc(b.x + b.h * 0.42, b.y + b.h / 2, s.px * 0.1, 0, Math.PI * 2));
  }, { color: "#ffc857" }),
  bubble("note", "Sticky note", { x: 0.6, y: 0.55 }, 0.2, (ctx, b, s) => {
    const fold = s.px * 0.45;
    paint(ctx, { ...s, lineWidth: 0 }, () => {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + b.w, b.y);
      ctx.lineTo(b.x + b.w, b.y + b.h - fold);
      ctx.lineTo(b.x + b.w - fold, b.y + b.h);
      ctx.lineTo(b.x, b.y + b.h);
      ctx.closePath();
    });
    paint(ctx, { ...s, color: "#d8bd45", lineWidth: 0 }, () => {
      ctx.moveTo(b.x + b.w, b.y + b.h - fold);
      ctx.lineTo(b.x + b.w - fold, b.y + b.h - fold);
      ctx.lineTo(b.x + b.w - fold, b.y + b.h);
      ctx.closePath();
    });
  }, { color: "#fff08a" }),
  bubble("pill", "Pill", { x: 0.75, y: 0.22 }, 0, (ctx, b, s) => {
    paint(ctx, s, () => rounded(ctx, b.x, b.y, b.w, b.h, b.h / 2));
  }),
  bubble("frame", "Double frame", { x: 0.6, y: 0.35 }, 0.3, (ctx, b, s) => {
    const gap = s.px * 0.14;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(2, s.px * 0.08);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.lineWidth = Math.max(1, s.px * 0.03);
    ctx.strokeRect(b.x - gap, b.y - gap, b.w + gap * 2, b.h + gap * 2);
  }, { textColor: "#ffffff" }),
  bubble("ticket", "Ticket", { x: 0.9, y: 0.35 }, 0.1, (ctx, b, s) => {
    const r = b.h * 0.18;
    paint(ctx, s, () => {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + b.w, b.y);
      ctx.lineTo(b.x + b.w, b.y + b.h / 2 - r);
      ctx.arc(b.x + b.w, b.y + b.h / 2, r, -Math.PI / 2, Math.PI / 2, true);
      ctx.lineTo(b.x + b.w, b.y + b.h);
      ctx.lineTo(b.x, b.y + b.h);
      ctx.lineTo(b.x, b.y + b.h / 2 + r);
      ctx.arc(b.x, b.y + b.h / 2, r, Math.PI / 2, -Math.PI / 2, true);
      ctx.closePath();
    });
  }, { color: "#9ee7ff" }),
  bubble("brackets", "Brackets", { x: 0.6, y: 0.2 }, 0.2, (ctx, b, s) => {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(2, s.px * 0.12);
    ctx.lineJoin = "miter";
    const arm = s.px * 0.4;
    for (const side of [0, 1]) {
      const x = side ? b.x + b.w : b.x;
      const d = side ? -arm : arm;
      ctx.beginPath();
      ctx.moveTo(x + d, b.y);
      ctx.lineTo(x, b.y);
      ctx.lineTo(x, b.y + b.h);
      ctx.lineTo(x + d, b.y + b.h);
      ctx.stroke();
    }
  }, { textColor: "#ffffff" }),
];

export function getBubble(id) {
  return BUBBLES.find((b) => b.id === id) || null;
}
