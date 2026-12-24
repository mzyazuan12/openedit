import { animIn, ease } from "./_core.js";

export default animIn("slide-up", "Slide In Up", (p) => ({ y: -2 * (1 - ease.outCubic(p)) }));
