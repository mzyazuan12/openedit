import { blendMode, SEPARABLE } from "./_helpers.js";

export default blendMode("overlay", "Overlay", "Contrast", `return hardLight3(top, base);`, SEPARABLE);
