// Caption templates: a look for every caption plus a spoken-word animation.

const stroke = (color, thickness) => ({ color, thickness });
const base = { size: 56, bold: true, align: "center", maxWidth: 0.85, color: "#ffffff", fill: null, stroke: null, strokes: null, shadow: null, glow: null, extrude: null, background: null, innerHighlight: null, case: "none", font: "'Avenir Next', 'Helvetica Neue', Arial, sans-serif" };
const t = (id, name, style, anim = null, y = 0.74) => ({ id, name, style: { ...base, ...style }, captionAnim: anim, y });

export const CAPTION_TEMPLATES = [
  t("plain", "Plain", { bold: false, size: 48, stroke: stroke("#000000", 40) }),
  t("karaoke", "Karaoke", { stroke: stroke("#000000", 45) }, { id: "karaoke", color: "#ffde00" }),
  t("pop", "Word pop", { font: "Impact, 'Arial Black', sans-serif", bold: false, size: 76, case: "upper", stroke: stroke("#000000", 55) }, { id: "word-pop", color: "#5cff8a" }),
  t("box", "Word box", { stroke: stroke("#000000", 30) }, { id: "word-box", color: "#7c6cff" }),
  t("one-word", "One word", { font: "Impact, 'Arial Black', sans-serif", bold: false, size: 120, case: "upper", stroke: stroke("#000000", 50) }, { id: "one-word", color: "#ffffff" }, 0.45),
  t("reveal", "Word by word", { stroke: stroke("#000000", 40) }, { id: "word-reveal", color: "#ffffff" }),
  t("dim", "Read along", { shadow: { units: "cc", color: "#000000", opacity: 0.9, blurriness: 20, distance: 8, angle: -45 } }, { id: "dim-unspoken", color: "#ffffff" }),
  t("underline", "Underline", { stroke: stroke("#000000", 35) }, { id: "word-underline", color: "#2fc4ff" }),
  t("boxed", "Boxed", { bold: false, color: "#ffffff", background: { units: "cc", color: "#000000", opacity: 0.7, style: "lines", round: 25, width: 30, height: 30, offsetX: 50, offsetY: 50 } }, { id: "word-color", color: "#ffde00" }),
  t("paper", "Paper", { color: "#111111", background: { units: "cc", color: "#ffffff", opacity: 1, style: "lines", round: 10, width: 30, height: 30, offsetX: 50, offsetY: 50 } }, { id: "read-along", color: "#7c6cff" }),
  t("neon", "Neon", { stroke: stroke("#ff2bd6", 20), glow: { units: "cc", color: "#ff2bd6", intensity: 70, range: 45, style: "soft" } }, { id: "word-color", color: "#7ff6ff" }),
  t("typewriter", "Typewriter", { font: "Menlo, 'Courier New', monospace", bold: false, size: 46, stroke: stroke("#000000", 35) }, { id: "typewriter", color: "#ffffff" }),
];

export const getCaptionTemplate = (id) => CAPTION_TEMPLATES.find((x) => x.id === id) || null;
