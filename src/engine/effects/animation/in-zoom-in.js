import { animIn, ease } from "./_core.js";

export default animIn("zoom-in", "Zoom In", (p) => ({ scale: 0.3 + 0.7 * ease.outCubic(p), opacity: Math.min(1, p * 3) }));
