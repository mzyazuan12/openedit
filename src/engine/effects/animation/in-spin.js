import { animIn, ease } from "./_core.js";

export default animIn("spin", "Spin In", (p) => {
    const e = ease.outCubic(p);
    return { rotation: -360 * (1 - e), scale: e, opacity: Math.min(1, p * 3) };
  });
