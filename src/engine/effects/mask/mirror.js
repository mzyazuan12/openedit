import { maskParams } from "./_common.js";

// A horizontal band through u_center; its thickness is u_size.y.
export default {
  id: "mirror",
  name: "Mirror",
  category: "mask",
  group: "Masks",
  params: maskParams(),
  maskDefaults: { center: [0.5, 0.5], size: [1, 0.3], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  vec2 p = maskSpace(uv);
  return maskCoverage(abs(p.y) - maskHalfSize().y);
}
`,
};
