import { animIn, ease } from "./_core.js";

export default animIn("slide-left", "Slide In Left", (p) => ({ x: 2 * (1 - ease.outCubic(p)) }));
