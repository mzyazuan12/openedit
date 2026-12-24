import { blendMode } from "./_helpers.js";

export default blendMode("add", "Add", "Lighten", `return min(base + top, 1.0);`);
