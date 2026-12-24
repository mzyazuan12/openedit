import { animIn, ease } from "./_core.js";

export default animIn("drop", "Drop In", (p) => {
    const e = ease.outBack(p, 1.4);
    const squash = Math.sin(Math.PI * p) * 0.12 * (1 - p);
    return { y: 1.2 * (1 - e), scaleY: 1 - squash, scaleX: 1 + squash, opacity: Math.min(1, p * 4) };
  });
