import { animCombo, TAU } from "./_core.js";

export default animCombo("bounce", "Bounce", 0.7, (f) => ({ y: 0.06 * Math.abs(Math.sin(Math.PI * f)), scaleY: 1 + 0.04 * Math.sin(TAU * f) }));
