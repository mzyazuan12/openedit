import { blendMode, SEPARABLE } from "./_helpers.js";

export default blendMode("color-burn", "Color Burn", "Darken", `return burn3(base, top);`, SEPARABLE);
