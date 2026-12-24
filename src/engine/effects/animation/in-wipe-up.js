import { animIn, ease } from "./_core.js";

export default animIn("wipe-up", "Wipe In Up", (p) => ({ clip: { top: 1 - ease.outCubic(p) } }));
