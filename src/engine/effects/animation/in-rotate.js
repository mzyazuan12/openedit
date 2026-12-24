import { animIn, ease } from "./_core.js";

export default animIn("rotate", "Rotate In", (p) => {
    const e = ease.outCubic(p);
    return { rotation: -90 * (1 - e), scale: 0.6 + 0.4 * e, opacity: Math.min(1, p * 2.5) };
  });
