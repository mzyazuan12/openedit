import { blendMode, NON_SEPARABLE } from "./_helpers.js";

export default blendMode("hue", "Hue", "Component", `return setLum(setSat(top, satOf(base)), lumOf(base));`, NON_SEPARABLE);
