import { animIn, ease } from "./_core.js";

export default animIn("typewriter", "Typewriter", (p) => ({ reveal: p }), { text: true, defaultDuration: 1.5 });
