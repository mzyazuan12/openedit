import { animIn, ease } from "./_core.js";

export default animIn("wipe-left", "Wipe In Left", (p) => ({ clip: { left: 1 - ease.outCubic(p) } }));
