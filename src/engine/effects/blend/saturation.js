import { blendMode, NON_SEPARABLE } from "./_helpers.js";

export default blendMode("saturation", "Saturation", "Component", `return setLum(setSat(base, satOf(top)), lumOf(base));`, NON_SEPARABLE);
