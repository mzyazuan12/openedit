import { blendMode } from "./_helpers.js";

export default blendMode("pin-light", "Pin Light", "Contrast", `return mix(min(base, 2.0 * top), max(base, 2.0 * top - 1.0), step(0.5, top));`);
