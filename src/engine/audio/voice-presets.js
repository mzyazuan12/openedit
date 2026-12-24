// Voice characters and voice filters, plus "Enhance voice", expressed as
// chain descriptors for voice-dsp.js. Parameters are 0..100 like CapCut's.

import { semitonesToRatio } from "./voice-dsp.js";

const p = (key, label, def) => ({ key, label, min: 0, max: 100, default: def });
const k = (v) => v / 100;
const filter = (kind, freq, q, gain) => ({ type: "filter", filter: kind, freq, q, gain });
// A pitch descriptor; `formant` defaults to following the pitch.
const pitch = (semitones, formant = null, extra = {}) => ({ type: "pitch", semitones, formant, ...extra });

export const VOICE_CATEGORIES = [
  ["filter", "Voice filters"],
  ["character", "Voice characters"],
];

export const VOICE_PRESETS = [
  // ---------------------------------------------------------- characters
  { id: "chipmunk", name: "Chipmunk", category: "character", params: [p("pitch", "Pitch", 60), p("timbre", "Timbre", 60)],
    chain: (v) => [pitch(3 + 7 * k(v.pitch), semitonesToRatio(1 + 7 * k(v.timbre)))] },
  { id: "helium", name: "Helium", category: "character", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(1 + 3 * k(v.strength), 1 + 0.9 * k(v.strength))] },
  { id: "kid", name: "Kid", category: "character", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(2 + 4 * k(v.strength), 1 + 0.3 * k(v.strength))] },
  { id: "deep", name: "Deep", category: "character", params: [p("pitch", "Pitch", 60), p("timbre", "Timbre", 50)],
    chain: (v) => [pitch(-2 - 6 * k(v.pitch), 1 - 0.28 * k(v.timbre))] },
  { id: "monster", name: "Monster", category: "character", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(-5 - 7 * k(v.strength), 1 - 0.35 * k(v.strength)), { type: "distortion", drive: 1 + 4 * k(v.strength), mix: 0.5, level: 0.8 }, filter("lowshelf", 220, 0.7, 5 * k(v.strength))] },
  { id: "robot", name: "Robot", category: "character", params: [p("frequency", "Frequency", 40), p("strength", "Strength", 80)],
    chain: (v) => [pitch(0, 1, { robot: 60 + 180 * k(v.frequency) }), { type: "echo", time: 0.012, feedback: 0.25 + 0.4 * k(v.strength), mix: 0.6 * k(v.strength), damp: 0.1 }, { type: "gain", gain: 1.9 }] },
  { id: "alien", name: "Alien", category: "character", params: [p("strength", "Strength", 60), p("frequency", "Frequency", 40)],
    chain: (v) => [pitch(2 + 6 * k(v.strength), 0.8), { type: "ring", freq: 20 + 120 * k(v.frequency), mix: 0.55 * k(v.strength) }, { type: "wobble", freq: 7, depth: 0.0015 * k(v.strength), mix: 1 }, { type: "gain", gain: 1.8 }] },
  { id: "synth", name: "Synth", category: "character", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(0, 1, { robot: 130 }), { type: "wobble", freq: 1.5, depth: 0.004, base: 0.015, mix: 0.5 * k(v.strength), spread: Math.PI }, { type: "gain", gain: 2 }] },
  { id: "ghost", name: "Ghost", category: "character", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(0, 1, { whisper: 1 }), { type: "reverb", decay: 2.2, preDelay: 0.03, damping: 0.3, mix: 0.6 * k(v.strength) }, { type: "gain", gain: 1.6 }] },

  // ---------------------------------------------------------- filters
  { id: "echo", name: "Echo", category: "filter", params: [p("quantity", "Quantity", 45), p("strength", "Strength", 60)],
    chain: (v) => [{ type: "echo", time: 0.26, feedback: 0.75 * k(v.quantity), mix: 0.8 * k(v.strength), damp: 0.25 }] },
  { id: "hall", name: "Hall", category: "filter", params: [p("room", "Room size", 50), p("strength", "Strength", 50)],
    chain: (v) => [{ type: "reverb", decay: 0.8 + 2.4 * k(v.room), preDelay: 0.015, damping: 0.45, mix: 0.8 * k(v.strength) }] },
  { id: "cathedral", name: "Cathedral", category: "filter", params: [p("room", "Room size", 70), p("strength", "Strength", 60)],
    chain: (v) => [{ type: "reverb", decay: 2 + 3 * k(v.room), preDelay: 0.04, damping: 0.35, mix: k(v.strength) }] },
  { id: "room", name: "Room", category: "filter", params: [p("strength", "Strength", 50)],
    chain: (v) => [{ type: "reverb", decay: 0.6, preDelay: 0.005, damping: 0.55, mix: 0.7 * k(v.strength) }] },
  { id: "phone", name: "Telephone", category: "filter", params: [p("strength", "Strength", 60)],
    chain: (v) => [filter("highpass", 200 + 250 * k(v.strength), 0.9), filter("highpass", 200 + 250 * k(v.strength), 0.7), filter("lowpass", 4200 - 1400 * k(v.strength), 0.9), filter("lowpass", 4200 - 1400 * k(v.strength), 0.7), { type: "distortion", drive: 1 + 3 * k(v.strength), mix: 0.5, level: 0.8 }] },
  { id: "radio", name: "Radio", category: "filter", params: [p("strength", "Strength", 60), p("noise", "Noise", 30)],
    chain: (v) => [filter("highpass", 100 + 400 * k(v.strength), 0.8), filter("lowpass", 8000 - 4500 * k(v.strength), 0.8), filter("peaking", 1800, 1.2, 8 * k(v.strength)), { type: "distortion", drive: 1 + 5 * k(v.strength), mix: 0.6, level: 0.7 }, { type: "noise", hiss: 0.04 * k(v.noise) }] },
  { id: "megaphone", name: "Megaphone", category: "filter", params: [p("strength", "Strength", 60)],
    chain: (v) => [filter("highpass", 350 + 300 * k(v.strength), 1), filter("lowpass", 4500, 1), filter("peaking", 1400, 2, 12 * k(v.strength)), { type: "distortion", drive: 2 + 10 * k(v.strength), mix: 0.85, level: 0.6 }, { type: "echo", time: 0.07, feedback: 0.15, mix: 0.2 * k(v.strength), damp: 0.4 }] },
  { id: "underwater", name: "Underwater", category: "filter", params: [p("depth", "Depth", 60)],
    chain: (v) => [{ type: "wobble", freq: 3.2, depth: 0.0035 * k(v.depth), base: 0.008, mix: 1 }, filter("lowpass", 1600 - 1300 * k(v.depth), 1.4), filter("lowpass", 1800 - 1300 * k(v.depth), 0.7), { type: "gain", gain: 1.3 }] },
  { id: "vinyl", name: "Vinyl", category: "filter", params: [p("noise", "Noise", 50), p("strength", "Strength", 50)],
    chain: (v) => [{ type: "wobble", freq: 0.55, depth: 0.0025 * k(v.strength), base: 0.008, mix: 1 }, filter("highpass", 80 + 120 * k(v.strength)), filter("lowpass", 11000 - 5500 * k(v.strength)), { type: "noise", hiss: 0.012 * k(v.noise), crackle: 0.5 * k(v.noise) }] },
  { id: "lofi", name: "Lo-fi", category: "filter", params: [p("strength", "Strength", 60)],
    chain: (v) => [{ type: "crush", rate: 22000 - 16000 * k(v.strength), bits: 14 - 6 * k(v.strength) }, filter("lowpass", 9000 - 5000 * k(v.strength))] },
  { id: "low-battery", name: "Low battery", category: "filter", params: [p("strength", "Strength", 60)],
    chain: (v) => [pitch(-1 - 3 * k(v.strength)), { type: "wobble", freq: 0.7, depth: 0.012 * k(v.strength), base: 0.016, mix: 1 }, { type: "crush", rate: 12000, bits: 9 }, filter("lowpass", 6000 - 3000 * k(v.strength))] },
  { id: "vibrato", name: "Vibrato", category: "filter", params: [p("depth", "Depth", 50), p("frequency", "Frequency", 45)],
    chain: (v) => [{ type: "wobble", freq: 3 + 8 * k(v.frequency), depth: 0.0006 + 0.003 * k(v.depth), base: 0.006, mix: 1 }] },
  { id: "tremble", name: "Tremble", category: "filter", params: [p("depth", "Depth", 60), p("frequency", "Frequency", 55)],
    chain: (v) => [{ type: "tremolo", freq: 4 + 14 * k(v.frequency), depth: k(v.depth) }] },
  { id: "distortion", name: "Distortion", category: "filter", params: [p("strength", "Strength", 50)],
    chain: (v) => [{ type: "distortion", drive: 2 + 30 * k(v.strength), mix: 1, level: 0.55 }] },
  { id: "surround", name: "Surround", category: "filter", params: [p("surround", "Surround rate", 60)],
    chain: (v) => [{ type: "wobble", freq: 0.35, depth: 0.005 * k(v.surround), base: 0.014, mix: 0.45, spread: Math.PI }] },
];

const BY_ID = new Map(VOICE_PRESETS.map((v) => [v.id, v]));
export const getVoicePreset = (id) => BY_ID.get(id) || null;

// The preset's parameter values for a segment's voiceEffect. `amount` (the
// older single slider) stands in for the first parameter.
export function voiceParams(voiceEffect) {
  const preset = getVoicePreset(voiceEffect?.id);
  if (!preset) return {};
  return Object.fromEntries(preset.params.map((param, i) => {
    const value = voiceEffect.params?.[param.key] ?? (i === 0 ? voiceEffect.amount : undefined) ?? param.default;
    return [param.key, Math.min(param.max, Math.max(param.min, Number(value)))];
  }));
}

// "Enhance voice": rumble cut, less mud, more presence and air, compression.
export function enhanceSpec(intensity = 50) {
  const a = Math.min(100, Math.max(0, intensity)) / 100;
  return [
    filter("highpass", 60 + 40 * a, 0.7),
    filter("peaking", 280, 1, -4 * a),
    filter("peaking", 3400, 0.9, 5 * a),
    filter("highshelf", 9000, 0.7, 3 * a),
    { type: "compressor", threshold: -14 - 16 * a, ratio: 1 + 3 * a, attack: 0.004, release: 0.14, makeup: 6 * a },
  ];
}

// The whole processing chain of a clip. Empty when the clip needs none.
export function chainSpec(segment) {
  if (!segment) return [];
  const spec = [];
  if (segment.channelFill) spec.push({ type: "channel", mode: segment.channelFill });
  const preset = getVoicePreset(segment.voiceEffect?.id);
  const nodes = preset ? preset.chain(voiceParams(segment.voiceEffect)) : [];
  // One pitch stage carries both the clip's pitch and the preset's.
  const own = segment.pitch || 0;
  const voicePitch = nodes.find((node) => node.type === "pitch");
  if (own || voicePitch) {
    const ratio = semitonesToRatio(own + (voicePitch?.semitones || 0));
    const formant = voicePitch?.formant != null ? voicePitch.formant * semitonesToRatio(own) : ratio;
    spec.push({ type: "pitch", ratio, formant, robot: voicePitch?.robot || 0, whisper: voicePitch?.whisper || 0 });
  }
  spec.push(...nodes.filter((node) => node.type !== "pitch"));
  if (segment.enhanceVoice) spec.push(...enhanceSpec(segment.enhanceVoice.intensity));
  return spec;
}
