import { maskParams } from "./_common.js";

export default {
  id: "heart",
  name: "Heart",
  category: "mask",
  group: "Masks",
  params: maskParams(),
  maskDefaults: { center: [0.5, 0.5], size: [0.3, 0.533], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  vec2 h = maskHalfSize();
  float s = min(h.x, h.y);
  return maskCoverage(sdHeart(maskSpace(uv) / h) * s);
}
`,
};
