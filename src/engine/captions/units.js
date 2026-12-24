// Ranges, defaults and unit conversions for text controls. The inspector shows
// the reference editor's numbers (see text-and-captions.md); the renderer
// turns them into pixels here.

// Canvas pixels per font-size point on a canvas whose short side is 1080 px.
export const SIZE_UNIT = 8;
export const FONT_SIZE = { min: 5, max: 300, typedMax: 9999, default: 15 };
export const CHAR_SPACING = { min: -10, max: 100, default: 0 };
export const LINE_SPACING = { min: -10, max: 100, default: 0 };
export const CURVE = { min: -360, max: 360, default: 0, reset: 72 };
export const TEXT_DURATION = 3_000_000;
export const KEYWORD_COLOR = "#ffde00";

export const sizeToPx = (size) => size * SIZE_UNIT;
export const pxToSize = (px) => Math.max(1, Math.round(px / SIZE_UNIT));

// Character spacing UI value (-10..100) -> extra pixels between characters.
export const charSpacingPx = (value, px) => (value / 100) * px;
// Line spacing UI value (-10..100) -> line advance in pixels.
export const lineAdvancePx = (value, px) => px * (1.2 + value / 100);

// Stroke thickness 0..100 -> outline radius in pixels.
export const strokePx = (thickness, px) => (thickness / 100) * px * 0.2;

export const DEFAULT_STROKE = Object.freeze({ color: "#000000", thickness: 40 });
export const DEFAULT_SHADOW = Object.freeze({ units: "cc", color: "#000000", opacity: 0.9, blurriness: 15, distance: 8, angle: -45 });
export const DEFAULT_GLOW = Object.freeze({ units: "cc", color: "#ffde00", intensity: 50, range: 30, style: "soft", angleX: 0, angleY: 0 });
export const DEFAULT_BACKGROUND = Object.freeze({ units: "cc", color: "#000000", opacity: 1, style: "box", round: 20, width: 30, height: 30, offsetX: 50, offsetY: 50 });
