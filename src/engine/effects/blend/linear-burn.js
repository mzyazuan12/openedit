import { blendMode } from "./_helpers.js";

export default blendMode("linear-burn", "Linear Burn", "Darken", `return max(base + top - 1.0, 0.0);`);
