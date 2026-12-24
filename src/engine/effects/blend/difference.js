import { blendMode } from "./_helpers.js";

export default blendMode("difference", "Difference", "Inversion", `return abs(base - top);`);
