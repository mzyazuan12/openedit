import { animIn, ease } from "./_core.js";

export default animIn("flip", "Flip In", (p) => ({ scaleX: Math.sin((ease.outCubic(p) * Math.PI) / 2), opacity: Math.min(1, p * 4) }));
