import { animIn, ease } from "./_core.js";

export default animIn("fade", "Fade In", (p) => ({ opacity: ease.outQuad(p) }));
