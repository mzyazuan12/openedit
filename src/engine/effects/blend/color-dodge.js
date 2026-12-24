import { blendMode, SEPARABLE } from "./_helpers.js";

export default blendMode("color-dodge", "Color Dodge", "Lighten", `return dodge3(base, top);`, SEPARABLE);
