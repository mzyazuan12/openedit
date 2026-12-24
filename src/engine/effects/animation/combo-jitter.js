import { animCombo } from "./_core.js";

export default animCombo("jitter", "Glitch Jitter", 0.8, (f) => {
    const step = Math.floor(f * 10);
    const table = [0, 0.02, -0.015, 0, 0.03, -0.025, 0, 0.01, -0.03, 0];
    return { x: table[step] || 0, opacity: step === 4 || step === 8 ? 0.7 : 1 };
  });
