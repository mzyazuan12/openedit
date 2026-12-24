import { animCombo, TAU } from "./_core.js";

export default animCombo("sway", "Sway", 2.4, (f) => ({ rotation: 5 * Math.sin(TAU * f), x: 0.012 * Math.sin(TAU * f) }));
