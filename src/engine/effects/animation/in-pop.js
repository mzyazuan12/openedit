import { animIn, ease } from "./_core.js";

export default animIn("pop", "Pop In", (p) => ({ scale: ease.outBack(p, 2.2), opacity: Math.min(1, p * 4) }));
