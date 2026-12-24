// Shared definition of the masks drawn on a canvas (mask/_matte.js): the
// shader only samples the matte.
import { maskParams } from "./_common.js";

export function customMask(id, name, extra = []) {
  return {
    id,
    name,
    category: "mask",
    group: "Masks",
    custom: true,
    params: maskParams(extra),
    uniforms: [{ name: "u_matte", type: "sampler2D" }],
    maskDefaults: { center: [0.5, 0.5], size: [1, 1], rotation: 0 },
    glsl: /* glsl */ `
float maskAt(vec2 uv) {
  return texture(u_matte, uv).r;
}
`,
  };
}
