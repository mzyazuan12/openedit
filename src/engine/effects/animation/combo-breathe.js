import { animCombo } from "./_core.js";

export default animCombo("breathe", "Breathe", 3, (f) => ({ scale: 1 + 0.04 * Math.pow(Math.sin(Math.PI * f), 2), opacity: 1 - 0.15 * Math.pow(Math.sin(Math.PI * f), 2) }));
