import { animIn, ease } from "./_core.js";

export default animIn("stretch", "Stretch In", (p) => {
    const e = ease.outBack(p, 1.6);
    return { scaleX: 2 - e, scaleY: 0.2 + 0.8 * e, opacity: Math.min(1, p * 3) };
  });
