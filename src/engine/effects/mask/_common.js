// Shared mask params. Masks render coverage (1 = keep) into all four channels.
//
// Standard mask uniforms (set by the compositor from the on-canvas gizmo):
//   u_center   vec2, uv units (0..1, y up), default (0.5, 0.5)
//   u_size     vec2, full width / height as fractions of the frame width / height
//   u_rotation float, degrees counter-clockwise
// Shapes are evaluated in "mask space" (see GLSL maskSpace()): units of the
// frame height, so a circle stays round on any aspect ratio. The two params
// below feed the remaining standard uniforms:
//   feather 0..100 -> u_feather = value * 0.005 (soft edge width in frame heights, up to 0.5)
//   invert  bool   -> u_invert (applied by the generated main(), not the body)

export const maskParams = (extra = []) => [
  ...extra,
  { key: "feather", label: "Feather", type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.005 },
  { key: "invert", label: "Invert", type: "bool", default: false },
];

export const MASK_DEFAULTS = { center: [0.5, 0.5], size: [0.5, 0.5], rotation: 0 };
