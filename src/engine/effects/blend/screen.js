import { blendMode } from "./_helpers.js";

export default blendMode("screen", "Screen", "Lighten", `return base + top - base * top;`);
