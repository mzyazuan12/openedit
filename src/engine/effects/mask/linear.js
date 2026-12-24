import { maskParams } from "./_common.js";

// Keeps everything below a line through u_center (rotate to change the side).
export default {
  id: "linear",
  name: "Linear",
  category: "mask",
  group: "Masks",
  params: maskParams(),
  maskDefaults: { center: [0.5, 0.5], size: [1, 1], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  return maskCoverage(maskSpace(uv).y);
}
`,
};
