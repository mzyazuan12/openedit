import { animCombo, TAU } from "./_core.js";

export default animCombo("jelly", "Jelly", 0.9, (f) => {
    const s = Math.sin(TAU * 2 * f) * Math.pow(Math.sin(Math.PI * f), 2);
    return { scaleX: 1 + 0.12 * s, scaleY: 1 - 0.12 * s };
  });
