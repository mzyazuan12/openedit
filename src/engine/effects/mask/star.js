import { maskParams } from "./_common.js";

export default {
  id: "star",
  name: "Star",
  category: "mask",
  group: "Masks",
  params: maskParams([
    { key: "points", label: "Points", type: "range", min: 3, max: 12, step: 1, default: 5 },
    { key: "inner", label: "Inner radius", type: "range", min: 10, max: 90, step: 1, default: 45, scale: 0.01 },
  ]),
  maskDefaults: { center: [0.5, 0.5], size: [0.3, 0.533], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  vec2 h = maskHalfSize();
  float s = min(h.x, h.y);
  return maskCoverage(sdStar(maskSpace(uv) / h, 1.0, floor(u_points + 0.5), u_inner) * s);
}
`,
};
