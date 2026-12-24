import { animCombo, TAU } from "./_core.js";

export default animCombo("shake", "Shake", 0.6, (f) => ({ x: 0.015 * (Math.sin(TAU * 3 * f) + 0.5 * Math.sin(TAU * 7 * f)), y: 0.01 * Math.sin(TAU * 5 * f), rotation: 1.5 * Math.sin(TAU * 4 * f) }));
