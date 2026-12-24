import { maskParams } from "./_common.js";

// Circle / ellipse filling the u_size box.
export default {
  id: "circle",
  name: "Circle",
  category: "mask",
  group: "Masks",
  params: maskParams(),
  maskDefaults: { center: [0.5, 0.5], size: [0.3, 0.533], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  vec2 h = maskHalfSize();
  vec2 p = maskSpace(uv);
  // Ellipse distance approximation: exact for circles, close near the edge otherwise.
  vec2 q = p / h;
  float k = length(q);
  vec2 grad = q / (h * max(k, 1e-6));
  float sd = (k - 1.0) / max(length(grad), 1e-6);
  return maskCoverage(sd);
}
`,
};
