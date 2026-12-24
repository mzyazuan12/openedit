// Turns a composited frame into the bytes the encoder wants: top-down RGBA, or
// BT.709 limited-range I420 converted on the GPU (under half the size, which
// matters for the readback and the trip to the main process).

import { HEADER } from "../gl.js";

// WebGL reads rows bottom-up and encoders want them top-down; flipping on the
// GPU is much cheaper than moving rows in JavaScript.
const FLIP_FS = `${HEADER}
uniform sampler2D u_src;
void main() { outColor = texture(u_src, vec2(v_uv.x, 1.0 - v_uv.y)); }`;

// Each output pixel holds four consecutive bytes of the Y, U, V planes. The
// readback returns rows from gl_FragCoord.y = 0 upwards, so byte order is the
// plain pixel index and nothing needs flipping.
const I420_FS = `${HEADER}
precision highp int;
uniform sampler2D u_src;
uniform vec2 u_size;    // source width, height
uniform float u_stride; // width of the packed target

vec3 pixel(int x, int y, int w, int h) {
  return texelFetch(u_src, ivec2(clamp(x, 0, w - 1), h - 1 - clamp(y, 0, h - 1)), 0).rgb;
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

float byteAt(int index, int w, int h) {
  int luminance = w * h;
  if (index < luminance) {
    return (16.0 + 219.0 * luma(pixel(index % w, index / w, w, h))) / 255.0;
  }
  int cw = w / 2;
  int quarter = cw * (h / 2);
  int c = index - luminance;
  if (c >= 2 * quarter) return 0.0;
  int plane = c / quarter;
  int p = c % quarter;
  int x = (p % cw) * 2;
  int y = (p / cw) * 2;
  // Left-sited chroma, as H.264 and HEVC assume.
  vec3 rgb = (pixel(x - 1, y, w, h) + 2.0 * pixel(x, y, w, h) + pixel(x + 1, y, w, h)
            + pixel(x - 1, y + 1, w, h) + 2.0 * pixel(x, y + 1, w, h) + pixel(x + 1, y + 1, w, h)) / 8.0;
  float yy = luma(rgb);
  float d = plane == 0 ? (rgb.b - yy) / 1.8556 : (rgb.r - yy) / 1.5748;
  return (128.0 + 224.0 * d) / 255.0;
}

void main() {
  int w = int(u_size.x), h = int(u_size.y);
  int first = (int(gl_FragCoord.y) * int(u_stride) + int(gl_FragCoord.x)) * 4;
  outColor = vec4(byteAt(first, w, h), byteAt(first + 1, w, h), byteAt(first + 2, w, h), byteAt(first + 3, w, h));
}`;

// Size of the packed target for a width × height I420 picture.
export function packedSize(width, height) {
  const bytes = (width * height * 3) / 2;
  const stride = Math.max(1, Math.ceil(width / 4));
  return { bytes, width: stride, height: Math.ceil(bytes / 4 / stride) };
}

// `target` is a compositor render target (or any GL texture of width × height).
export function readFrame(gl, target, width, height, format = "rgba") {
  const packed = format === "i420" ? packedSize(width, height) : { bytes: width * height * 4, width, height };
  const out = gl.acquire(packed.width, packed.height);
  if (format === "i420") {
    gl.pass(gl.program("export:i420", I420_FS), { target: out, textures: { u_src: target }, uniforms: { u_size: [width, height], u_stride: packed.width } });
  } else {
    gl.pass(gl.program("export:flip", FLIP_FS), { target: out, textures: { u_src: target } });
  }
  const pixels = new Uint8Array(packed.width * packed.height * 4);
  gl.gl.bindFramebuffer(gl.gl.FRAMEBUFFER, out.framebuffer);
  gl.gl.readPixels(0, 0, packed.width, packed.height, gl.gl.RGBA, gl.gl.UNSIGNED_BYTE, pixels);
  gl.release(out);
  return pixels.length === packed.bytes ? pixels : pixels.subarray(0, packed.bytes);
}
