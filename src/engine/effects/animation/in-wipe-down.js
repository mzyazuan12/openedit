import { animIn, ease } from "./_core.js";

export default animIn("wipe-down", "Wipe In Down", (p) => ({ clip: { bottom: 1 - ease.outCubic(p) } }));
