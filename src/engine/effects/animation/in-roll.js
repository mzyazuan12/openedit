import { animIn, ease } from "./_core.js";

export default animIn("roll", "Roll In", (p) => {
    const e = ease.outCubic(p);
    return { x: -1.5 * (1 - e), rotation: 360 * (1 - e), opacity: Math.min(1, p * 3) };
  });
