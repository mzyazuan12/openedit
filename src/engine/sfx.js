// Sound effects synthesised on demand (no sample library needed). Each one
// renders with an OfflineAudioContext to a WAV data URL.

export const SOUND_EFFECTS = [
  { id: "whoosh", name: "Whoosh", group: "Transitions", duration: 0.9 },
  { id: "swoosh-fast", name: "Fast swoosh", group: "Transitions", duration: 0.45 },
  { id: "riser", name: "Riser", group: "Transitions", duration: 2.5 },
  { id: "downer", name: "Down sweep", group: "Transitions", duration: 1.2 },
  { id: "glitch", name: "Glitch", group: "Transitions", duration: 0.6 },
  { id: "pop", name: "Pop", group: "UI", duration: 0.25 },
  { id: "click", name: "Click", group: "UI", duration: 0.08 },
  { id: "ding", name: "Ding", group: "UI", duration: 1.4 },
  { id: "notify", name: "Notification", group: "UI", duration: 0.7 },
  { id: "error", name: "Error buzz", group: "UI", duration: 0.5 },
  { id: "coin", name: "Coin", group: "UI", duration: 0.5 },
  { id: "typing", name: "Typing", group: "UI", duration: 1.6 },
  { id: "boom", name: "Boom", group: "Impacts", duration: 2.0 },
  { id: "hit", name: "Hit", group: "Impacts", duration: 0.6 },
  { id: "thud", name: "Thud", group: "Impacts", duration: 0.5 },
  { id: "laser", name: "Laser", group: "Fun", duration: 0.5 },
  { id: "boing", name: "Boing", group: "Fun", duration: 0.8 },
  { id: "shutter", name: "Camera shutter", group: "Fun", duration: 0.35 },
  { id: "heartbeat", name: "Heartbeat", group: "Fun", duration: 1.8 },
  { id: "tick", name: "Clock tick", group: "Fun", duration: 2.0 },
  { id: "applause", name: "Applause", group: "Ambience", duration: 3.0 },
  { id: "wind", name: "Wind", group: "Ambience", duration: 4.0 },
  { id: "rain", name: "Rain", group: "Ambience", duration: 4.0 },
];

const cache = new Map();

function noiseBuffer(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < data.length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buffer;
}

function noise(ctx, start, seconds) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, seconds);
  src.start(start);
  return src;
}

function env(ctx, node, points) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, 0);
  for (const [t, v, curve] of points) {
    if (curve === "exp") g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v), t);
    else g.gain.linearRampToValueAtTime(v, t);
  }
  node.connect(g);
  return g;
}

function tone(ctx, type, freq, start, stop) {
  const osc = ctx.createOscillator();
  osc.type = type;
  if (typeof freq === "number") osc.frequency.setValueAtTime(freq, start);
  else freq(osc.frequency);
  osc.start(start);
  osc.stop(stop);
  return osc;
}

function filter(ctx, node, type, freq, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  if (typeof freq === "number") f.frequency.value = freq;
  else freq(f.frequency);
  f.Q.value = q;
  node.connect(f);
  return f;
}

function build(ctx, id, out) {
  const d = SOUND_EFFECTS.find((s) => s.id === id).duration;
  switch (id) {
    case "whoosh":
    case "swoosh-fast": {
      const n = noise(ctx, 0, d);
      const f = filter(ctx, n, "bandpass", (p) => { p.setValueAtTime(300, 0); p.exponentialRampToValueAtTime(3500, d * 0.55); p.exponentialRampToValueAtTime(600, d); }, 1.2);
      env(ctx, f, [[d * 0.5, 0.9], [d, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "riser": {
      const n = noise(ctx, 0, d);
      const f = filter(ctx, n, "bandpass", (p) => { p.setValueAtTime(200, 0); p.exponentialRampToValueAtTime(6000, d); }, 2);
      env(ctx, f, [[d * 0.95, 0.8], [d, 0.0001]]).connect(out);
      const o = tone(ctx, "sawtooth", (p) => { p.setValueAtTime(110, 0); p.exponentialRampToValueAtTime(880, d); }, 0, d);
      env(ctx, filter(ctx, o, "lowpass", 2000), [[d * 0.95, 0.15], [d, 0.0001]]).connect(out);
      break;
    }
    case "downer": {
      const o = tone(ctx, "sine", (p) => { p.setValueAtTime(900, 0); p.exponentialRampToValueAtTime(60, d); }, 0, d);
      env(ctx, o, [[0.02, 0.7], [d, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "glitch": {
      for (let i = 0; i < 9; i += 1) {
        const t = (i / 9) * d;
        const o = tone(ctx, i % 2 ? "square" : "sawtooth", 200 + ((i * 397) % 1800), t, t + 0.05);
        env(ctx, o, [[t + 0.005, 0.25], [t + 0.05, 0.0001]]).connect(out);
      }
      break;
    }
    case "pop": {
      const o = tone(ctx, "sine", (p) => { p.setValueAtTime(900, 0); p.exponentialRampToValueAtTime(180, 0.12); }, 0, d);
      env(ctx, o, [[0.005, 0.9], [d, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "click": {
      const n = noise(ctx, 0, d);
      env(ctx, filter(ctx, n, "highpass", 2500), [[0.002, 0.8], [0.05, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "ding":
    case "notify": {
      const notes = id === "ding" ? [1318.5] : [987.8, 1318.5];
      notes.forEach((f, i) => {
        const t = i * 0.14;
        for (const [k, a] of [[1, 0.5], [2.76, 0.12], [5.4, 0.05]]) {
          const o = tone(ctx, "sine", f * k, t, d);
          env(ctx, o, [[t + 0.005, a], [d, 0.0001, "exp"]]).connect(out);
        }
      });
      break;
    }
    case "error": {
      const o = tone(ctx, "square", 140, 0, d);
      env(ctx, filter(ctx, o, "lowpass", 900), [[0.01, 0.35], [0.22, 0.35], [0.24, 0.0001], [0.27, 0.35], [d, 0.0001]]).connect(out);
      break;
    }
    case "coin": {
      [[987.8, 0], [1318.5, 0.08]].forEach(([f, t]) => {
        const o = tone(ctx, "square", f, t, d);
        env(ctx, filter(ctx, o, "lowpass", 5000), [[t + 0.005, 0.25], [d, 0.0001, "exp"]]).connect(out);
      });
      break;
    }
    case "typing": {
      for (let i = 0; i < 12; i += 1) {
        const t = i * 0.12 + ((i * 37) % 5) * 0.012;
        const n = noise(ctx, t, 0.04);
        env(ctx, filter(ctx, n, "bandpass", 3000 + ((i * 211) % 1500), 3), [[t, 0.0001], [t + 0.003, 0.7], [t + 0.035, 0.0001, "exp"]]).connect(out);
      }
      break;
    }
    case "boom":
    case "hit":
    case "thud": {
      const top = id === "boom" ? 120 : id === "hit" ? 220 : 160;
      const o = tone(ctx, "sine", (p) => { p.setValueAtTime(top, 0); p.exponentialRampToValueAtTime(35, d); }, 0, d);
      env(ctx, o, [[0.005, 1], [d, 0.0001, "exp"]]).connect(out);
      const n = noise(ctx, 0, d);
      env(ctx, filter(ctx, n, "lowpass", id === "hit" ? 4000 : 1200), [[0.003, id === "thud" ? 0.3 : 0.7], [d * 0.6, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "laser": {
      const o = tone(ctx, "sawtooth", (p) => { p.setValueAtTime(2400, 0); p.exponentialRampToValueAtTime(200, d); }, 0, d);
      env(ctx, filter(ctx, o, "lowpass", 4000), [[0.005, 0.35], [d, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "boing": {
      const o = tone(ctx, "sine", (p) => {
        p.setValueAtTime(180, 0);
        for (let i = 1; i <= 10; i += 1) p.linearRampToValueAtTime(180 + (i % 2 ? 120 : -40) * Math.exp(-i * 0.3), (i / 10) * d);
      }, 0, d);
      env(ctx, o, [[0.01, 0.8], [d, 0.0001, "exp"]]).connect(out);
      break;
    }
    case "shutter": {
      [0, 0.12].forEach((t) => {
        const n = noise(ctx, t, 0.08);
        env(ctx, filter(ctx, n, "bandpass", 2200, 1.5), [[t, 0.0001], [t + 0.004, 0.9], [t + 0.07, 0.0001, "exp"]]).connect(out);
      });
      break;
    }
    case "heartbeat": {
      [0, 0.22, 0.9, 1.12].forEach((t, i) => {
        const o = tone(ctx, "sine", (p) => { p.setValueAtTime(90, t); p.exponentialRampToValueAtTime(40, t + 0.15); }, t, t + 0.2);
        env(ctx, o, [[t, 0.0001], [t + 0.01, i % 2 ? 0.6 : 1], [t + 0.18, 0.0001, "exp"]]).connect(out);
      });
      break;
    }
    case "tick": {
      for (let i = 0; i < 4; i += 1) {
        const t = i * 0.5;
        const o = tone(ctx, "square", i % 2 ? 1800 : 2400, t, t + 0.03);
        env(ctx, filter(ctx, o, "highpass", 1000), [[t, 0.0001], [t + 0.002, 0.3], [t + 0.03, 0.0001, "exp"]]).connect(out);
      }
      break;
    }
    case "applause": {
      for (let i = 0; i < 160; i += 1) {
        const t = ((i * 0.6180339) % 1) * (d - 0.1);
        const n = noise(ctx, t, 0.03);
        env(ctx, filter(ctx, n, "bandpass", 1200 + ((i * 331) % 2500), 1.5), [[t, 0.0001], [t + 0.002, 0.25], [t + 0.03, 0.0001, "exp"]]).connect(out);
      }
      break;
    }
    case "wind": {
      const n = noise(ctx, 0, d);
      const f = filter(ctx, n, "bandpass", (p) => { p.setValueAtTime(400, 0); for (let i = 1; i <= 8; i += 1) p.linearRampToValueAtTime(300 + ((i * 173) % 500), (i / 8) * d); }, 3);
      env(ctx, f, [[0.8, 0.8], [d - 0.6, 0.8], [d, 0.0001]]).connect(out);
      break;
    }
    case "rain": {
      const n = noise(ctx, 0, d);
      env(ctx, filter(ctx, filter(ctx, n, "highpass", 1200), "lowpass", 7000), [[0.5, 0.35], [d - 0.5, 0.35], [d, 0.0001]]).connect(out);
      break;
    }
    default:
      break;
  }
}

function toWav(buffer) {
  const channels = buffer.numberOfChannels;
  const length = buffer.length * channels * 2 + 44;
  const view = new DataView(new ArrayBuffer(length));
  const write = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, length - 8, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length - 44, true);
  let offset = 44;
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  for (let i = 0; i < buffer.length; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(view.buffer);
}

// → { url (WAV data URL), duration (µs) }
export async function renderSoundEffect(id) {
  if (cache.has(id)) return cache.get(id);
  const fx = SOUND_EFFECTS.find((s) => s.id === id);
  if (!fx) throw new Error(`Unknown sound effect ${id}`);
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(fx.duration * rate), rate);
  const master = ctx.createGain();
  master.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  build(ctx, id, master);
  const rendered = await ctx.startRendering();
  const bytes = toWav(rendered);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const result = { url: `data:audio/wav;base64,${btoa(binary)}`, duration: Math.round(fx.duration * 1e6) };
  cache.set(id, result);
  return result;
}
