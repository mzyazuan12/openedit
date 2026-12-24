import { animIn, ease } from "./_core.js";

export default animIn("elastic", "Elastic In", (p) => ({ scale: ease.outElastic(p), opacity: Math.min(1, p * 5) }));
