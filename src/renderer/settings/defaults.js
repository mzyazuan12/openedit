// Openedit preferences: defaults and validation. Pure, no imports, so tests and
// the store can share it. Image duration and cache retention defaults follow
// the reference editor (5 s / 150 frames, 30 days).

export const DEFAULT_SETTINGS = Object.freeze({
  projectsRoot: "",          // "" = ~/Movies/Openedit/Projects
  cacheDir: "",              // "" = inside the app data folder
  cacheAutoDelete: true,
  cacheDays: 30,
  autosaveSeconds: 1,
  largeStepFrames: 10,
  largeAdjustUnits: 10,
  imageDurationUnit: "s",    // "s" | "frames"
  imageDurationSeconds: 5,
  imageDurationFrames: 150,
  targetLoudness: -23,
  defaultFps: 30,
  exportSound: true,
  keymap: "default",         // "default" | "fcpx"
  hardwareEncode: true,
  hardwareDecode: true,
  optimization: "none",      // "none" | "smart" | "deep"
  proxyEnabled: false,
  notifications: false,
});

export const CACHE_DAY_OPTIONS = [15, 30, 60, 90];
export const AUTOSAVE_OPTIONS = [
  [1, "1 second"], [5, "5 seconds"], [15, "15 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"],
];
export const FPS_OPTIONS = [24, 25, 29.97, 30, 50, 59.94, 60];
export const LOUDNESS_OPTIONS = [
  [-23, "Default (-23 LUFS)"], [-14, "YouTube (-14 LUFS)"], [-12, "TikTok (-12 LUFS)"],
];
export const OPTIMIZATION_OPTIONS = [["none", "None"], ["smart", "Smart optimization"], ["deep", "Deep optimization"]];

const RANGES = {
  cacheDays: [1, 365],
  autosaveSeconds: [1, 3600],
  largeStepFrames: [1, 100],
  largeAdjustUnits: [1, 100],
  imageDurationSeconds: [0.1, 100],
  imageDurationFrames: [1, 3000],
  targetLoudness: [-70, 0],
  defaultFps: [1, 120],
};

const CHOICES = {
  imageDurationUnit: ["s", "frames"],
  keymap: ["default", "fcpx"],
  optimization: ["none", "smart", "deep"],
};

const WHOLE = new Set(["cacheDays", "autosaveSeconds", "largeStepFrames", "largeAdjustUnits", "imageDurationFrames"]);

// Unknown keys are dropped, wrong types fall back and numbers are clamped.
export function normalizeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return out;
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    const value = raw[key];
    if (value === undefined || value === null || typeof value !== typeof fallback) continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) continue;
      const [min, max] = RANGES[key] || [-Infinity, Infinity];
      let n = Math.min(max, Math.max(min, value));
      if (WHOLE.has(key)) n = Math.round(n);
      if (key === "imageDurationSeconds") n = Math.round(n * 10) / 10;
      out[key] = n;
    } else if (CHOICES[key]) {
      if (CHOICES[key].includes(value)) out[key] = value;
    } else out[key] = value;
  }
  return out;
}

// Length of a newly placed still image, in µs.
export function imageDurationUs(settings, fps = 30) {
  const s = normalizeSettings(settings);
  if (s.imageDurationUnit === "frames") return Math.round((s.imageDurationFrames / (fps || 30)) * 1e6);
  return Math.round(s.imageDurationSeconds * 1e6);
}

export function autosaveDelayMs(settings) {
  return normalizeSettings(settings).autosaveSeconds * 1000;
}

// Highest preview size (long side, px) for the playback quality menu's setting.
export function previewQuality(settings) {
  const mode = normalizeSettings(settings).optimization;
  return mode === "deep" ? "quarter" : mode === "smart" ? "half" : "auto";
}
