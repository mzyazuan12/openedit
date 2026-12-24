// Canvas background patterns, drawn procedurally (our own designs).

export const PATTERNS = [
  { id: "dots", name: "Dots", colors: ["#1f2233", "#f2b441"] },
  { id: "stripes", name: "Stripes", colors: ["#e8e4da", "#3a6ea5"] },
  { id: "grid", name: "Grid", colors: ["#101418", "#2f6f62"] },
  { id: "checker", name: "Checker", colors: ["#2b2b30", "#3c3c44"] },
  { id: "waves", name: "Waves", colors: ["#0f2a44", "#4fb3bf"] },
  { id: "sunset", name: "Sunset", colors: ["#2b1055", "#ff8a5c"] },
  { id: "aurora", name: "Aurora", colors: ["#031d2b", "#38d9a9"] },
  { id: "confetti", name: "Confetti", colors: ["#f7f3ea", "#e8575a"] },
];

export function drawPattern(id, ctx, width, height) {
  const pattern = PATTERNS.find((p) => p.id === id) || PATTERNS[0];
  const [a, b] = pattern.colors;
  const unit = Math.max(width, height) / 24;
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = b;
  ctx.strokeStyle = b;
  if (id === "stripes") {
    ctx.lineWidth = unit * 0.5;
    for (let x = -height; x < width + height; x += unit * 1.4) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();
    }
  } else if (id === "grid") {
    ctx.lineWidth = Math.max(1, unit * 0.08);
    for (let x = 0; x <= width; x += unit) ctx.fillRect(x, 0, ctx.lineWidth, height);
    for (let y = 0; y <= height; y += unit) ctx.fillRect(0, y, width, ctx.lineWidth);
  } else if (id === "checker") {
    for (let y = 0; y * unit < height; y += 1) for (let x = y % 2; x * unit < width; x += 2) ctx.fillRect(x * unit, y * unit, unit, unit);
  } else if (id === "waves") {
    ctx.lineWidth = unit * 0.18;
    for (let y = unit; y < height + unit; y += unit) {
      ctx.beginPath();
      for (let x = 0; x <= width; x += unit / 6) ctx.lineTo(x, y + Math.sin((x / unit) * Math.PI) * unit * 0.25);
      ctx.stroke();
    }
  } else if (id === "sunset" || id === "aurora") {
    const gradient = ctx.createLinearGradient(0, 0, id === "aurora" ? width : 0, height);
    gradient.addColorStop(0, a);
    gradient.addColorStop(id === "aurora" ? 0.55 : 1, b);
    if (id === "aurora") gradient.addColorStop(1, "#4c3a8f");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  } else if (id === "confetti") {
    const colors = [b, "#3a6ea5", "#f2b441", "#2f6f62"];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 160; i += 1) {
      ctx.save();
      ctx.translate(random() * width, random() * height);
      ctx.rotate(random() * Math.PI);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-unit * 0.25, -unit * 0.1, unit * 0.5, unit * 0.2);
      ctx.restore();
    }
  } else {
    for (let y = 0; y * unit <= height; y += 1) {
      for (let x = 0; x * unit <= width + unit; x += 1) {
        ctx.beginPath();
        ctx.arc(x * unit + (y % 2 ? unit / 2 : 0), y * unit, unit * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
