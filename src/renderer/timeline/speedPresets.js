// Curve speed presets: t is the position along the clip, v the speed there.
// These are Openedit's own curves for the familiar preset names.

const points = (...list) => list.map(([t, v]) => ({ t, v }));

export const SPEED_PRESETS = [
  { id: "montage", name: "Montage", points: points([0, 0.9], [0.2, 3.4], [0.38, 0.6], [0.62, 0.6], [0.8, 3.4], [1, 0.9]) },
  { id: "hero", name: "Hero", points: points([0, 1], [0.28, 4.2], [0.45, 0.4], [0.55, 0.4], [0.72, 4.2], [1, 1]) },
  { id: "bullet", name: "Bullet", points: points([0, 4.8], [0.33, 4.8], [0.45, 0.35], [0.55, 0.35], [0.67, 4.8], [1, 4.8]) },
  { id: "jumpCut", name: "Jump cut", points: points([0, 0.7], [0.38, 0.7], [0.46, 6], [0.54, 6], [0.62, 0.7], [1, 0.7]) },
  { id: "flashIn", name: "Flash in", points: points([0, 6], [0.18, 4.4], [0.45, 1], [0.7, 1], [1, 1]) },
  { id: "flashOut", name: "Flash out", points: points([0, 1], [0.3, 1], [0.55, 1], [0.82, 4.4], [1, 6]) },
];

export const CUSTOM_CURVE = points([0, 1], [0.25, 1], [0.5, 1], [0.75, 1], [1, 1]);

export function presetOf(curve) {
  if (!curve) return "none";
  const match = SPEED_PRESETS.find((preset) => preset.points.length === curve.length && preset.points.every((p, i) => Math.abs(p.t - curve[i].t) < 1e-4 && Math.abs(p.v - curve[i].v) < 1e-3));
  return match ? match.id : "custom";
}
