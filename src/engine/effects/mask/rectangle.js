import { maskParams } from "./_common.js";

export default {
  id: "rectangle",
  name: "Rectangle",
  category: "mask",
  group: "Masks",
  params: maskParams([
    { key: "radius", label: "Corner radius", type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 },
  ]),
  maskDefaults: { center: [0.5, 0.5], size: [0.5, 0.5], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  vec2 h = maskHalfSize();
  return maskCoverage(sdRoundBox(maskSpace(uv), h, u_radius * min(h.x, h.y)));
}
`,
};
