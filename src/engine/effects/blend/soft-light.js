import { blendMode } from "./_helpers.js";

export default blendMode("soft-light", "Soft Light", "Contrast", `vec3 d = mix(((16.0 * base - 12.0) * base + 4.0) * base, sqrt(base), step(0.25, base));
  vec3 lo = base - (1.0 - 2.0 * top) * base * (1.0 - base);
  vec3 hi = base + (2.0 * top - 1.0) * (d - base);
  return mix(lo, hi, step(0.5, top));`);
