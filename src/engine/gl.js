// Small WebGL2 toolkit: cached programs, textures, a framebuffer pool and
// full-screen passes. Every texture is stored with straight (not
// premultiplied) alpha and uploaded flipped, so uv (0,0) is the bottom-left
// of the image in every pass.

export const FULLSCREEN_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

export const HEADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
`;

export class GL {
  constructor(canvas, { preserveDrawingBuffer = false } = {}) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer, desynchronized: false });
    if (!gl) throw new Error("WebGL2 is not available.");
    this.gl = gl;
    this.canvas = canvas;
    this.programs = new Map();
    this.pool = [];
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quad = buffer;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.errors = [];
  }

  // Compiles (once) and returns a program with its uniform table.
  program(key, fragmentSource, vertexSource = FULLSCREEN_VS) {
    const cached = this.programs.get(key);
    if (cached) return cached;
    const gl = this.gl;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`Shader ${key} failed: ${log}`);
      }
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.bindAttribLocation(program, 0, "a_pos");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Program ${key} failed to link: ${gl.getProgramInfoLog(program)}`);
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i += 1) {
      const info = gl.getActiveUniform(program, i);
      const name = info.name.replace(/\[0\]$/, "");
      uniforms[name] = { location: gl.getUniformLocation(program, info.name), type: info.type, size: info.size };
    }
    const entry = { program, uniforms, key };
    this.programs.set(key, entry);
    return entry;
  }

  texture({ filter = "linear" } = {}) {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const mode = filter === "nearest" ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return { texture, width: 1, height: 1 };
  }

  // Uploads a video/image/canvas/ImageBitmap into `tex`.
  upload(tex, source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    tex.width = source.videoWidth || source.naturalWidth || source.width || 1;
    tex.height = source.videoHeight || source.naturalHeight || source.height || 1;
    return tex;
  }

  uploadPixels(tex, width, height, rgba) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    tex.width = width;
    tex.height = height;
    return tex;
  }

  // A render target of exactly width × height from the pool.
  acquire(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const index = this.pool.findIndex((item) => item.width === w && item.height === h);
    if (index >= 0) return this.pool.splice(index, 1)[0];
    const gl = this.gl;
    const tex = this.texture();
    gl.bindTexture(gl.TEXTURE_2D, tex.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.texture, 0);
    return { ...tex, width: w, height: h, framebuffer };
  }

  release(target) {
    if (!target || !target.framebuffer) return;
    this.pool.push(target);
    // Keep the pool bounded.
    while (this.pool.length > 24) {
      const old = this.pool.shift();
      this.gl.deleteFramebuffer(old.framebuffer);
      this.gl.deleteTexture(old.texture);
    }
  }

  clear(target, color = [0, 0, 0, 0]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, target ? target.width : this.canvas.width, target ? target.height : this.canvas.height);
    gl.clearColor(...color);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // Runs `entry` over the whole of `target` (null = the canvas).
  // `textures`: { uniformName: tex }, `uniforms`: { name: number | number[] }.
  pass(entry, { target = null, textures = {}, uniforms = {} } = {}) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, target ? target.width : this.canvas.width, target ? target.height : this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(entry.program);
    gl.bindVertexArray(this.vao);
    let unit = 0;
    for (const [name, tex] of Object.entries(textures)) {
      const uniform = entry.uniforms[name];
      if (!uniform || !tex) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex.texture);
      gl.uniform1i(uniform.location, unit);
      unit += 1;
    }
    for (const [name, value] of Object.entries(uniforms)) {
      const uniform = entry.uniforms[name];
      if (!uniform) continue;
      setUniform(gl, uniform, value);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Reads target pixels as top-down RGBA rows (ready for an encoder).
  read(target) {
    const gl = this.gl;
    const width = target ? target.width : this.canvas.width;
    const height = target ? target.height : this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const row = width * 4;
    const flipped = new Uint8Array(pixels.length);
    for (let y = 0; y < height; y += 1) flipped.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    return flipped;
  }
}

function setUniform(gl, uniform, value) {
  const { location, type } = uniform;
  const v = typeof value === "boolean" ? (value ? 1 : 0) : value;
  switch (type) {
    case gl.FLOAT: gl.uniform1f(location, Array.isArray(v) ? v[0] : v); break;
    case gl.FLOAT_VEC2: gl.uniform2fv(location, v); break;
    case gl.FLOAT_VEC3: gl.uniform3fv(location, v); break;
    case gl.FLOAT_VEC4: gl.uniform4fv(location, v); break;
    case gl.INT: case gl.BOOL: gl.uniform1i(location, Array.isArray(v) ? v[0] : v); break;
    case gl.FLOAT_MAT3: gl.uniformMatrix3fv(location, false, v); break;
    default: if (typeof v === "number") gl.uniform1f(location, v);
  }
}

// "#rrggbb" or [r,g,b] (0..1 or 0..255) → [r,g,b] in 0..1.
export function rgb(color) {
  if (Array.isArray(color)) return color.map((c) => (c > 1 ? c / 255 : c)).slice(0, 3);
  const hex = String(color || "#000000").replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex.padEnd(6, "0");
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
}
