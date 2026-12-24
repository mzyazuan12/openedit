import { blendMode, SEPARABLE } from "./_helpers.js";

export default blendMode("vivid-light", "Vivid Light", "Contrast", `vec3 lo = burn3(base, 2.0 * top);
  vec3 hi = dodge3(base, 2.0 * (top - 0.5));
  return mix(lo, hi, step(0.5, top));`, SEPARABLE);
