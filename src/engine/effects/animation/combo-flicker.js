import { animCombo, bumpAt } from "./_core.js";

export default animCombo("flicker", "Flicker", 1, (f) => ({ opacity: 1 - 0.7 * (bumpAt(f, 0.2, 0.04) + bumpAt(f, 0.3, 0.03) + bumpAt(f, 0.72, 0.05)) }));
