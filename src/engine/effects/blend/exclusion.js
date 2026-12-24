import { blendMode } from "./_helpers.js";

export default blendMode("exclusion", "Exclusion", "Inversion", `return base + top - 2.0 * base * top;`);
