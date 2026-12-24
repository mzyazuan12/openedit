import { animCombo, TAU } from "./_core.js";

export default animCombo("wobble", "Wobble", 0.7, (f) => ({ scaleX: 1 + 0.06 * Math.sin(TAU * f), scaleY: 1 - 0.06 * Math.sin(TAU * f) }));
