import { animIn, ease } from "./_core.js";

export default animIn("slide-right", "Slide In Right", (p) => ({ x: -2 * (1 - ease.outCubic(p)) }));
