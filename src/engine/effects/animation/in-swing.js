import { animIn, ease } from "./_core.js";

export default animIn("swing", "Swing In", (p) => ({ rotation: 30 * Math.pow(1 - p, 2) * Math.cos(p * 3 * Math.PI), opacity: Math.min(1, p * 4) }));
