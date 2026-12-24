import { animIn, ease } from "./_core.js";

export default animIn("zoom-out", "Zoom Down", (p) => ({ scale: 1.8 - 0.8 * ease.outCubic(p), opacity: Math.min(1, p * 3) }));
