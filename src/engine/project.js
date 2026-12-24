// Openedit project model.
//
// A project is plain JSON so it can be saved, diffed and undone cheaply.
// All times are integers in microseconds (1 s = 1_000_000), which keeps
// frame maths exact at any common frame rate.
//
//   project
//     canvas      { width, height, ratio, background }
//     fps
//     materials   { [id]: material }   imported media and generated assets
//     tracks      [ track ]            drawn top to bottom; index 0 is the top
//     markers     [ { id, time, label, color } ]
//
//   track    { id, kind, main?, muted, hidden, locked, segments: [segment] }
//   segment  { id, materialId, start, duration, sourceStart, speed, ... }
//
// Track kinds: video (video/image clips), audio, text, sticker, effect,
// filter, adjust. Exactly one video track is the main track (magnetic: no
// gaps, clips ripple). Overlay video tracks sit above it.

export const US = 1_000_000;

export const TRACK_KINDS = ["video", "audio", "text", "sticker", "effect", "filter", "adjust"];

export const RATIOS = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "4:3": [1440, 1080],
  "3:4": [1080, 1440],
  "21:9": [2560, 1080],
  "2:1": [2160, 1080],
  "4:5": [1080, 1350],
  "5.8\"": [1125, 2436],
  "2.35:1": [2538, 1080],
  "1.85:1": [1998, 1080],
};

let counter = 0;
export function uid(prefix = "id") {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// The most video tracks (main plus picture-in-picture) a project can hold.
export const MAX_VIDEO_TRACKS = 40;

export function createProject({ name = "Untitled", ratio = "16:9", fps = 30 } = {}) {
  const [width, height] = RATIOS[ratio] || RATIOS["16:9"];
  const now = Date.now();
  return {
    format: "openedit-project",
    version: 1,
    id: uid("prj"),
    name,
    createdAt: now,
    updatedAt: now,
    fps,
    canvas: { width, height, ratio, background: { type: "color", color: "#000000", blur: 0, image: null } },
    materials: {},
    tracks: [createTrack("video", { main: true })],
    markers: [],
    cover: null,
  };
}

export function createTrack(kind, extra = {}) {
  if (!TRACK_KINDS.includes(kind)) throw new Error(`Unknown track kind: ${kind}`);
  return { id: uid("trk"), kind, main: false, muted: false, hidden: false, locked: false, segments: [], ...extra };
}

// Material kinds and what they need:
//   video  { path, duration, width, height, fps, hasAudio, rotation }
//   image  { path, width, height }   (duration is chosen per segment)
//   audio  { path, duration, sampleRate, channels }
//   text / sticker / effect / filter / adjust / transition: generated, no path
//   compound { duration, width, height, timeline: { tracks, markers, mainMagnet } }
//
// Optional segment fields set by timeline editing: groupId (group), linkId
// (video/audio pair), color (label), disabled, audioDetached + detachedVolume.
// Optional track field: height ("short" | "default" | "tall" or pixels).
// Optional project fields: mainMagnet (false = free main track), linkKinds
// (linkage settings), compoundStack (timelines left while editing a compound).
export function createMaterial(kind, fields = {}) {
  return { id: uid("mat"), kind, name: fields.name || kind, ...fields };
}

export const DEFAULT_TRANSFORM = Object.freeze({ x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false });

export const DEFAULT_ADJUST = Object.freeze({
  brightness: 0, contrast: 0, saturation: 0, exposure: 0, temperature: 0, tint: 0,
  highlights: 0, shadows: 0, whites: 0, blacks: 0, sharpen: 0, clarity: 0, vignette: 0,
  fade: 0, grain: 0, lightSensation: 0, hue: 0,
});

export function createSegment(material, fields = {}) {
  const kind = material.kind;
  const visual = kind === "video" || kind === "image" || kind === "compound";
  const base = {
    id: uid("seg"),
    materialId: material.id,
    start: 0,
    duration: material.duration || 5 * US,
    sourceStart: 0,
    speed: 1,
    speedCurve: null,        // [{ t: 0..1, v: speed }] for curve speed
    reverse: false,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    keyframes: {},           // { property: [{ t (µs from segment start), v, ease }] }
  };
  if (visual || kind === "text" || kind === "sticker") {
    Object.assign(base, {
      transform: { ...DEFAULT_TRANSFORM },
      opacity: 1,
      blend: "normal",
      crop: { x: 0, y: 0, w: 1, h: 1 },
      animations: { in: null, out: null, combo: null },
      mask: null,
      tracking: null,
    });
  }
  if (visual) {
    Object.assign(base, {
      adjust: { ...DEFAULT_ADJUST },
      filter: null,          // { id, intensity }
      chroma: null,          // { color, intensity, shadow }
      removeBg: false,
      stabilize: 0,
      transition: null,      // transition into the next clip on the same track: { id, duration }
      background: null,      // canvas fill behind this clip: { type, color, blur, image }
      effects: [],           // clip effects: [{ id, params }]
      retouch: null,
      denoise: false,
      freeze: false,
    });
  }
  if (kind === "adjust") base.adjust = { ...DEFAULT_ADJUST };
  if (kind === "filter") base.intensity = 100;
  if (kind === "effect") base.params = {};
  if (kind === "audio" || kind === "video" || kind === "compound") {
    Object.assign(base, { voiceEffect: null, denoise: false, normalize: false, pitch: 0, keepPitch: true, beats: [] });
  }
  return { ...base, ...fields };
}

export function segmentEnd(segment) {
  return segment.start + segment.duration;
}

// Source time used by a segment, honouring speed (constant speed only; curve
// speed is resolved by resolve.js).
export function sourceSpan(segment) {
  return Math.round(segment.duration * segment.speed);
}

export function projectDuration(project) {
  let end = 0;
  for (const track of project.tracks) {
    for (const segment of track.segments) end = Math.max(end, segmentEnd(segment));
  }
  return end;
}

export function mainTrack(project) {
  return project.tracks.find((track) => track.main) || null;
}

export function findSegment(project, segmentId) {
  for (const track of project.tracks) {
    const index = track.segments.findIndex((segment) => segment.id === segmentId);
    if (index >= 0) return { track, segment: track.segments[index], index };
  }
  return null;
}

export function frameDuration(project) {
  return Math.round(US / (project.fps || 30));
}

export function snapToFrame(project, time) {
  const frame = US / (project.fps || 30);
  return Math.round(Math.round(time / frame) * frame);
}

export function formatTimecode(time, fps = 30) {
  const negative = time < 0;
  const total = Math.abs(time);
  const seconds = Math.floor(total / US);
  const frames = Math.floor(((total % US) / US) * fps + 1e-6);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${negative ? "-" : ""}${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`;
}

// Checks a loaded project and fills in fields added by later versions.
export function normalizeProject(input) {
  if (!input || input.format !== "openedit-project") throw new Error("Not an Openedit project file.");
  const project = structuredClone(input);
  project.materials ||= {};
  project.tracks ||= [];
  project.markers ||= [];
  if (!project.tracks.some((track) => track.main)) {
    const video = project.tracks.find((track) => track.kind === "video");
    if (video) video.main = true;
    else project.tracks.push(createTrack("video", { main: true }));
  }
  const timelines = [project.tracks];
  for (const material of Object.values(project.materials)) if (material.kind === "compound") timelines.push(material.timeline?.tracks || []);
  for (const tracks of timelines) {
    for (const track of tracks) {
      track.segments ||= [];
      track.segments.sort((a, b) => a.start - b.start);
      for (let i = 0; i < track.segments.length; i += 1) {
        const material = project.materials[track.segments[i].materialId] || { kind: track.kind === "video" ? "video" : track.kind };
        track.segments[i] = { ...createSegment(material, { id: track.segments[i].id }), ...track.segments[i] };
      }
    }
  }
  return project;
}
