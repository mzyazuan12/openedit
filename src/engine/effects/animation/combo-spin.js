import { animCombo } from "./_core.js";

export default animCombo("spin", "Spin", 2, (f) => ({ rotation: -360 * f }));
