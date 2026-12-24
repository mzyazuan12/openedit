import { animIn, ease } from "./_core.js";

export default animIn("rise", "Rise In", (p) => ({ y: -0.25 * (1 - ease.outCubic(p)), opacity: ease.outQuad(p) }));
