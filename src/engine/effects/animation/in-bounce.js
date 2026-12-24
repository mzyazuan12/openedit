import { animIn, ease } from "./_core.js";

export default animIn("bounce", "Bounce In", (p) => ({ y: 0.8 * (1 - ease.outBounce(p)), opacity: Math.min(1, p * 4) }));
