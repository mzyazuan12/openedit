import { animCombo, bumpAt } from "./_core.js";

export default animCombo("heartbeat", "Heartbeat", 0.9, (f) => ({ scale: 1 + 0.1 * bumpAt(f, 0.15, 0.1) + 0.06 * bumpAt(f, 0.38, 0.1) }));
