import { animIn, ease } from "./_core.js";

export default animIn("shake", "Shake In", (p) => ({ x: Math.sin(p * 44) * 0.05 * Math.pow(1 - p, 2), opacity: Math.min(1, p * 3) }));
