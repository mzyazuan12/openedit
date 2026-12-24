import { animCombo, TAU } from "./_core.js";

export default animCombo("orbit", "Orbit", 2, (f) => ({ x: 0.03 * Math.sin(TAU * f), y: 0.03 * (1 - Math.cos(TAU * f)) }));
