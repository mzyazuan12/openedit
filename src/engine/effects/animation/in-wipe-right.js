import { animIn, ease } from "./_core.js";

export default animIn("wipe-right", "Wipe In Right", (p) => ({ clip: { right: 1 - ease.outCubic(p) } }));
