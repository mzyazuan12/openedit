import { blendMode } from "./_helpers.js";

export default blendMode("soft-light", "Soft Light", "Contrast", `vec3 lo = base - (1.0 - 2.0 * top) * base * (1.0 - base);
  vec3 hi = sqrt(base) * (2.0 * top - 1.0) + 2.0 * base * (1.0 - top);
  return mix(lo, hi, step(0.5, top));`);
