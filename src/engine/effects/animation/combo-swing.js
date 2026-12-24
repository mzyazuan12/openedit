import { animCombo, TAU } from "./_core.js";

export default animCombo("swing", "Swing", 1.2, (f) => ({ rotation: 12 * Math.sin(TAU * f) }));
