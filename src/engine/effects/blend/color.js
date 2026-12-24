import { blendMode, NON_SEPARABLE } from "./_helpers.js";

export default blendMode("color", "Color", "Component", `return setLum(top, lumOf(base));`, NON_SEPARABLE);
