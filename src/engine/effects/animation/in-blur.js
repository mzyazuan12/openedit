import { animIn, ease } from "./_core.js";

export default animIn("blur", "Blur In", (p) => {
    const e = ease.outCubic(p);
    return { blur: 0.04 * (1 - e), scale: 1.08 - 0.08 * e, opacity: ease.outQuad(p) };
  });
