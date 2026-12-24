import { animIn, ease } from "./_core.js";

export default animIn("slide-down", "Slide In Down", (p) => ({ y: 2 * (1 - ease.outCubic(p)) }));
