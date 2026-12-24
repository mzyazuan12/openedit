import { animCombo } from "./_core.js";

export default animCombo("pulse", "Pulse", 0.8, (f) => ({ scale: 1 + 0.08 * Math.pow(Math.sin(Math.PI * f), 2) }));
