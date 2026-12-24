import { blendMode, SEPARABLE } from "./_helpers.js";

export default blendMode("hard-light", "Hard Light", "Contrast", `return hardLight3(base, top);`, SEPARABLE);
