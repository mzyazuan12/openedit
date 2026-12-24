import { maskParams } from "./_common.js";

// Two parallel bands (a film strip without perforations). Each band is
// u_size.y / 2 thick; "gap" is the space between them in frame heights.
export default {
  id: "filmstrip",
  name: "Filmstrip",
  category: "mask",
  group: "Masks",
  params: maskParams([
    { key: "gap", label: "Gap", type: "range", min: 0, max: 100, step: 1, default: 20, scale: 0.01 },
  ]),
  maskDefaults: { center: [0.5, 0.5], size: [1, 0.4], rotation: 0 },
  glsl: /* glsl */ `
float maskAt(vec2 uv) {
  float t = maskHalfSize().y * 0.5;
  float c = u_gap * 0.5 + t;
  vec2 p = maskSpace(uv);
  return maskCoverage(abs(abs(p.y) - c) - t);
}
`,
};
