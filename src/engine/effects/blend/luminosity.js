import { blendMode, NON_SEPARABLE } from "./_helpers.js";

export default blendMode("luminosity", "Luminosity", "Component", `return setLum(base, lumOf(top));`, NON_SEPARABLE);
