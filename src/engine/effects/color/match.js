// Color match: moves the clip's Lab mean and spread to those of a reference.

const vec3 = (name) => ({ name, type: "vec3" });

export default {
  id: "match",
  name: "Color match",
  category: "color",
  group: "Color",
  params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 85, scale: 0.01 }],
  uniforms: [vec3("u_srcMean"), vec3("u_srcStd"), vec3("u_dstMean"), vec3("u_dstStd")],
  glsl: /* glsl */ `
float toLin(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
float toGam(float v) { v = max(v, 0.0); return v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
float labF(float t) { return t > 0.008856 ? pow(t, 1.0 / 3.0) : 7.787 * t + 16.0 / 116.0; }
float labInv(float f) { float c = f * f * f; return c > 0.008856 ? c : (f - 16.0 / 116.0) / 7.787; }
vec3 rgb2lab(vec3 c) {
  vec3 l = vec3(toLin(c.r), toLin(c.g), toLin(c.b));
  float x = labF(dot(l, vec3(0.4124, 0.3576, 0.1805)) / 0.95047);
  float y = labF(dot(l, vec3(0.2126, 0.7152, 0.0722)));
  float z = labF(dot(l, vec3(0.0193, 0.1192, 0.9505)) / 1.08883);
  return vec3(116.0 * y - 16.0, 500.0 * (x - y), 200.0 * (y - z));
}
vec3 lab2rgb(vec3 lab) {
  float y = (lab.x + 16.0) / 116.0;
  vec3 xyz = vec3(labInv(y + lab.y / 500.0) * 0.95047, labInv(y), labInv(y - lab.z / 200.0) * 1.08883);
  return vec3(
    toGam(dot(xyz, vec3(3.2406, -1.5372, -0.4986))),
    toGam(dot(xyz, vec3(-0.9689, 1.8758, 0.0415))),
    toGam(dot(xyz, vec3(0.0557, -0.2040, 1.0570))));
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  vec3 ratio = clamp((u_dstStd + 0.5) / (u_srcStd + 0.5), vec3(0.4), vec3(2.0));
  vec3 lab = (rgb2lab(c) - u_srcMean) * ratio + u_dstMean;
  return vec4(mix(c, clamp(lab2rgb(lab), 0.0, 1.0), u_intensity), src.a);
}
`,
};
