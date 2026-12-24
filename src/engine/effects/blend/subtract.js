import { blendMode } from "./_helpers.js";

export default blendMode("subtract", "Subtract", "Inversion", `return max(base - top, 0.0);`);
