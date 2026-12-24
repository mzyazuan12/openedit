import { animCombo, TAU } from "./_core.js";

export default animCombo("float", "Float", 2, (f) => ({ y: 0.03 * Math.sin(TAU * f), rotation: 1.2 * Math.sin(TAU * 2 * f) }));
