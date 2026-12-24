import { blendMode } from "./_helpers.js";

export default blendMode("linear-light", "Linear Light", "Contrast", `return clamp(base + 2.0 * top - 1.0, 0.0, 1.0);`);
