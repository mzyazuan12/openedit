// Text effect presets and quick style presets. Everything is procedural (fills,
// strokes, shadows, glow, extrusion); no image or font assets.

// A preset replaces all decoration and leaves font, size and layout alone.
export const DECORATION_RESET = Object.freeze({
  color: "#ffffff", fill: null, stroke: null, strokes: null, shadow: null, glow: null, extrude: null, background: null, innerHighlight: null,
});

export function applyPreset(style, preset) {
  return { ...style, ...DECORATION_RESET, ...(preset?.style || {}) };
}

const linear = (angle, ...colors) => ({ type: "linear", angle, stops: colors.map((c, i) => [colors.length === 1 ? 0 : i / (colors.length - 1), c]) });
const radial = (...colors) => ({ type: "radial", stops: colors.map((c, i) => [i / Math.max(1, colors.length - 1), c]) });
const stroke = (color, thickness) => ({ color, thickness });
const shadow = (color, opacity, blurriness, distance, angle = -45) => ({ units: "cc", color, opacity, blurriness, distance, angle });
const glow = (color, intensity, range) => ({ units: "cc", color, intensity, range, style: "soft" });
const extrude = (color, depth, angle = 45) => ({ color, depth, angle });
const fx = (id, name, group, style) => ({ id, name, group, style });

export const TEXT_EFFECTS = [
  fx("sunset", "Sunset", "Gradient", { fill: linear(90, "#ffe259", "#ff6a5b", "#d63af9"), stroke: stroke("#2a0a3d", 35) }),
  fx("ocean", "Ocean", "Gradient", { fill: linear(90, "#c8fbff", "#2fc4ff", "#2142d6"), stroke: stroke("#06224f", 35) }),
  fx("candy", "Candy", "Gradient", { fill: linear(0, "#ff7ab6", "#ffd36e", "#7ae9ff"), stroke: stroke("#ffffff", 40), shadow: shadow("#5b1e55", 0.8, 10, 12) }),
  fx("aurora", "Aurora", "Gradient", { fill: linear(25, "#7cffb2", "#59c2ff", "#b18cff"), glow: glow("#59c2ff", 35, 30) }),
  fx("ember", "Ember", "Gradient", { fill: linear(90, "#fff3a0", "#ff8a00", "#c4140c"), glow: glow("#ff5a00", 45, 35) }),
  fx("ice", "Ice", "Gradient", { fill: linear(90, "#ffffff", "#bfe8ff", "#6fb7ff"), stroke: stroke("#1c4d8c", 30), glow: glow("#aee3ff", 30, 25) }),
  fx("pastel", "Pastel", "Gradient", { fill: linear(0, "#ffd1dc", "#fff5ba", "#c8f7dc", "#cfd8ff") }),
  fx("sunburst", "Sunburst", "Gradient", { fill: radial("#fffbd0", "#ffc93c", "#ff6f3c"), stroke: stroke("#5a1f00", 35) }),

  fx("gold", "Gold", "Metallic", { fill: linear(90, "#fff6c2", "#e9b949", "#8a5a12", "#f5d67b", "#fff0b0"), stroke: stroke("#4a2f05", 28), innerHighlight: { color: "#ffffff", opacity: 0.55 }, shadow: shadow("#000000", 0.6, 12, 10) }),
  fx("silver", "Silver", "Metallic", { fill: linear(90, "#ffffff", "#c8ced6", "#6b737e", "#dfe4ea", "#ffffff"), stroke: stroke("#22262c", 28), innerHighlight: { color: "#ffffff", opacity: 0.6 }, shadow: shadow("#000000", 0.6, 12, 10) }),
  fx("chrome", "Chrome", "Metallic", { fill: { type: "linear", angle: 90, stops: [[0, "#eaf6ff"], [0.48, "#6aa6d8"], [0.52, "#3a2410"], [0.8, "#c98b3f"], [1, "#fff3d6"]] }, stroke: stroke("#ffffff", 30), shadow: shadow("#000000", 0.7, 8, 10) }),
  fx("copper", "Copper", "Metallic", { fill: linear(90, "#ffd2b3", "#c4703f", "#6e3214", "#e79a6a"), stroke: stroke("#2e1305", 28), innerHighlight: { color: "#ffe9db", opacity: 0.5 } }),

  fx("neon-pink", "Neon pink", "Neon", { color: "#ffffff", stroke: stroke("#ff3df0", 22), glow: glow("#ff2bd6", 85, 55) }),
  fx("neon-blue", "Neon blue", "Neon", { color: "#ffffff", stroke: stroke("#22b7ff", 22), glow: glow("#1f8bff", 85, 55) }),
  fx("neon-green", "Neon green", "Neon", { color: "#f4fff6", stroke: stroke("#33ff7a", 22), glow: glow("#19ff66", 80, 55) }),
  fx("neon-amber", "Neon amber", "Neon", { color: "#fffaf0", stroke: stroke("#ffb020", 22), glow: glow("#ff8c00", 80, 55) }),

  fx("outline-black", "Black outline", "Outline", { color: "#ffffff", stroke: stroke("#000000", 50) }),
  fx("outline-white", "White outline", "Outline", { color: "#111111", stroke: stroke("#ffffff", 50) }),
  fx("double", "Double outline", "Outline", { color: "#ffffff", stroke: stroke("#ff4d6d", 35), strokes: [stroke("#ffffff", 75)] }),
  fx("triple", "Triple outline", "Outline", { color: "#ffd23f", stroke: stroke("#111111", 30), strokes: [stroke("#ffffff", 60), stroke("#111111", 85)] }),
  fx("hollow", "Hollow", "Outline", { color: "#00000000", stroke: stroke("#ffffff", 22) }),

  fx("3d-red", "3D red", "3D", { color: "#ffffff", stroke: stroke("#8f0f1f", 20), extrude: extrude("#d81e3a", 60) }),
  fx("3d-retro", "3D retro", "3D", { color: "#ffe66d", stroke: stroke("#2b1b4a", 25), extrude: extrude("#ff5d73", 70), shadow: shadow("#2b1b4a", 0.9, 0, 18) }),
  fx("3d-blue", "3D blue", "3D", { fill: linear(90, "#ffffff", "#a9d8ff"), extrude: extrude("#1c4fd6", 55) }),
  fx("3d-block", "3D block", "3D", { color: "#111111", stroke: stroke("#ffffff", 30), extrude: extrude("#ffffff", 45, 135) }),

  fx("comic", "Comic", "Fun", { color: "#ffe81a", stroke: stroke("#111111", 55), extrude: extrude("#111111", 35) }),
  fx("glitch", "Glitch", "Fun", { color: "#ffffff", extrude: null, shadow: shadow("#00f0ff", 1, 0, 9, 180), glow: null, strokes: null, stroke: stroke("#ff005c", 10) }),
  fx("pop-shadow", "Pop shadow", "Fun", { color: "#ffffff", shadow: shadow("#7c6cff", 1, 0, 20) }),
  fx("soft-shadow", "Soft shadow", "Fun", { color: "#ffffff", shadow: shadow("#000000", 0.75, 45, 10, -90) }),
  fx("sticker", "Sticker", "Fun", { color: "#ff5c8a", stroke: stroke("#ffffff", 80), shadow: shadow("#000000", 0.45, 20, 8) }),
  fx("vintage", "Vintage", "Fun", { color: "#f3e3bd", stroke: stroke("#5b3a22", 25), shadow: shadow("#8a4b2a", 0.9, 0, 12) }),
];

// The small "Preset style" swatches of the Basic tab.
export const STYLE_PRESETS = [
  fx("white", "White", "", { color: "#ffffff" }),
  fx("black", "Black", "", { color: "#000000" }),
  fx("white-black", "White, black edge", "", { color: "#ffffff", stroke: stroke("#000000", 40) }),
  fx("black-white", "Black, white edge", "", { color: "#000000", stroke: stroke("#ffffff", 40) }),
  fx("yellow-black", "Yellow, black edge", "", { color: "#ffde00", stroke: stroke("#000000", 40) }),
  fx("white-red", "White, red edge", "", { color: "#ffffff", stroke: stroke("#e5383b", 40) }),
  fx("white-blue", "White, blue edge", "", { color: "#ffffff", stroke: stroke("#2f6bff", 40) }),
  fx("white-pink", "White, pink edge", "", { color: "#ffffff", stroke: stroke("#ff4d9d", 40) }),
  fx("green-black", "Green, black edge", "", { color: "#5cff8a", stroke: stroke("#000000", 40) }),
  fx("boxed-black", "Black box", "", { color: "#ffffff", background: { units: "cc", color: "#000000", opacity: 1, style: "box", round: 20, width: 30, height: 30, offsetX: 50, offsetY: 50 } }),
  fx("boxed-white", "White box", "", { color: "#000000", background: { units: "cc", color: "#ffffff", opacity: 1, style: "box", round: 20, width: 30, height: 30, offsetX: 50, offsetY: 50 } }),
  fx("boxed-yellow", "Yellow box", "", { color: "#000000", background: { units: "cc", color: "#ffde00", opacity: 1, style: "lines", round: 0, width: 30, height: 20, offsetX: 50, offsetY: 50 } }),
  fx("boxed-glass", "Glass box", "", { color: "#ffffff", background: { units: "cc", color: "#000000", opacity: 0.55, style: "lines", round: 40, width: 30, height: 30, offsetX: 50, offsetY: 50 } }),
  fx("shadowed", "Shadow", "", { color: "#ffffff", shadow: shadow("#000000", 0.9, 15, 8) }),
  fx("glowing", "Glow", "", { color: "#ffffff", glow: glow("#7c6cff", 70, 45) }),
  fx("sunny", "Orange", "", { fill: linear(90, "#fff07c", "#ff9f1c"), stroke: stroke("#402000", 35) }),
];
