import { blendMode } from "./_helpers.js";

export default blendMode("divide", "Divide", "Inversion", `vec3 q = base / max(top, vec3(1e-4));
  return clamp(mix(q, vec3(1.0), step(top, vec3(0.0)) * step(1e-6, base)), 0.0, 1.0);`);
