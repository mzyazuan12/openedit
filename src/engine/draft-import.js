// CapCut draft -> Openedit project (pure function, no file or network access).
//
// Reads the parsed JSON of a CapCut Desktop `draft_info.json` (tracks of
// segments that point at typed material lists, all times in integer
// microseconds) and builds an Openedit project. The mapping goes field by
// field and skips what it does not know.
//
//   draftToProject(draft, options) -> { project, warnings, stats, mediaPaths }
//
// options
//   name        project name (default: draft.name, meta.draft_name, "Imported draft")
//   meta        parsed draft_meta_info.json (name, timestamps), optional
//   draftDir    folder of the draft, used to resolve `##_draftpath_placeholder_..._##` paths
//   fileUrl     (absolutePath) => url used for sticker images (default: file:// URL)
//   now         timestamp in ms for createdAt/updatedAt when the draft has none
//   imageDuration  fallback length (µs) for still images with no duration (5 s)
//
// Converted: video, photo, audio, text and sticker segments, their timing,
// source offset, constant speed, volume, fades, hidden state, reverse, clip
// transform (position, scale, rotation, flip, alpha), position / scale /
// rotation / opacity / volume keyframes, canvas ratio and size, fps, markers
// and transitions whose name matches an Openedit transition.
// Reported in `warnings` and not converted: effects, filters, adjust layers,
// masks, other keyframes, curve speed, animations, text templates, cloud
// stickers, compound clips.

import { createProject, createTrack, createMaterial, createSegment, normalizeProject, uid, US, RATIOS } from "./project.js";
import { reflowMain } from "./ops.js";
import { listEffects } from "./effects/index.js";

const RATIO_MAP = {
  "16:9": "16:9",
  "9:16": "9:16",
  "1:1": "1:1",
  "4:3": "4:3",
  "3:4": "3:4",
  "2:1": "2:1",
  "235:100": "2.35:1",
  "2.35:1": "2.35:1",
  "185:100": "1.85:1",
  "1.85:1": "1.85:1",
  "1125:2436": '5.8"',
  "1.125:2.436": '5.8"',
  "4:5": "4:5",
  "21:9": "21:9",
};

const PLACEHOLDER_RE = /##_draftpath_placeholder_[^#]*_##/g;

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const roundUs = (v) => Math.max(0, Math.round(num(v)));

function toFileUrl(p) {
  return `file://${encodeURI(String(p)).replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
}

export function resolveDraftPath(raw, draftDir) {
  let p = String(raw || "");
  if (!p) return "";
  if (draftDir) p = p.replace(PLACEHOLDER_RE, draftDir.replace(/\/+$/, ""));
  else p = p.replace(PLACEHOLDER_RE, "");
  return p;
}

function hexFromColor(c, fallback = null) {
  if (Array.isArray(c) && c.length >= 3) {
    const h = (x) => Math.max(0, Math.min(255, Math.round(num(x) * 255))).toString(16).padStart(2, "0");
    return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
  }
  if (typeof c === "string" && /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) return `#${c.replace("#", "").slice(0, 6).toLowerCase()}`;
  return fallback;
}

function solidColor(fill) {
  return hexFromColor(fill?.content?.solid?.color) || hexFromColor(fill?.color);
}

// Draft size units to Openedit pixels at a 1080-pixel-high canvas. CapCut's
// style `size` is a relative unit (about 5-15 for common titles); 8 maps to
// Openedit's default 64 px.
const TEXT_SIZE_FACTOR = 8;

function parseTextMaterial(mat) {
  let content = mat.content;
  let parsed = null;
  if (typeof content === "string") {
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = null;
    }
  } else if (isObj(content)) parsed = content;
  const text = parsed && typeof parsed.text === "string" ? parsed.text : typeof content === "string" && !parsed ? content : String(mat.text || mat.recognize_text || "");
  const s0 = arr(parsed?.styles)[0] || {};
  const style = {};
  const size = num(s0.size, num(mat.font_size, 0));
  if (size > 0) style.size = Math.round(size * TEXT_SIZE_FACTOR);
  const color = solidColor(s0.fill) || hexFromColor(mat.text_color);
  if (color) style.color = color;
  if (s0.bold || num(mat.bold_width) > 0) style.bold = true;
  if (s0.italic || num(mat.italic_degree) > 0) style.italic = true;
  if (s0.underline || mat.underline) style.underline = true;
  const stroke = arr(s0.strokes)[0];
  const strokeColor = stroke ? solidColor(stroke) : hexFromColor(mat.border_color);
  const strokeWidth = stroke ? num(stroke.width) : num(mat.border_width);
  if (strokeColor && strokeWidth > 0) style.stroke = { color: strokeColor, width: Math.max(1, Math.round(strokeWidth * 40)) };
  const align = num(mat.alignment, 1);
  style.align = align === 0 ? "left" : align === 2 ? "right" : "center";
  if (num(mat.letter_spacing)) style.letterSpacing = Math.round(num(mat.letter_spacing) * 10);
  const bg = hexFromColor(mat.background_color);
  if (bg && num(mat.background_alpha) > 0) style.background = { color: bg, opacity: Math.min(1, num(mat.background_alpha)), radius: 6, padding: 12 };
  if (mat.has_shadow) {
    style.shadow = { color: hexFromColor(mat.shadow_color, "#000000"), blur: Math.round(num(mat.shadow_smoothing, 0.45) * 20), distance: Math.round(num(mat.shadow_distance, 5)), angle: num(mat.shadow_angle, -45), opacity: Math.min(1, num(mat.shadow_alpha, 0.9)) };
  }
  return { text, style };
}

function transformFromClip(clip) {
  const out = {};
  if (!isObj(clip)) return { transform: {}, opacity: 1 };
  const t = clip.transform || {};
  const s = clip.scale || {};
  const sx = num(s.x, 1);
  const sy = num(s.y, 1);
  const transform = {
    x: num(t.x),
    y: -num(t.y), // CapCut +y is up, Openedit +y is down
    scale: 1,
    scaleX: sx,
    scaleY: sy,
    rotation: num(clip.rotation),
    flipH: !!clip.flip?.horizontal,
    flipV: !!clip.flip?.vertical,
  };
  if (Math.abs(sx - sy) < 1e-6) {
    transform.scale = sx;
    transform.scaleX = 1;
    transform.scaleY = 1;
  }
  out.transform = transform;
  out.opacity = Math.max(0, Math.min(1, num(clip.alpha, 1)));
  return out;
}

// CapCut keyframes: [{ property_type, keyframe_list: [{ time_offset, values,
// curveType }] }]. Times are µs from the start of the segment.
function keyframesFromSegment(list, duration, warn) {
  const read = new Map();
  for (const property of arr(list)) {
    const type = String(property?.property_type || "");
    const points = arr(property?.keyframe_list)
      .map((k) => ({
        t: Math.min(duration, roundUs(k?.time_offset)),
        v: num(arr(k?.values)[0], NaN),
        ease: k?.curveType && k.curveType !== "Line" ? "easeInOut" : "linear",
      }))
      .filter((k) => Number.isFinite(k.v))
      .sort((a, b) => a.t - b.t);
    if (points.length) read.set(type, points);
  }
  const out = {};
  const map = (from, path, convert = (v) => v) => {
    const points = read.get(from);
    if (!points) return;
    out[path] = points.map((k) => ({ ...k, v: convert(k.v) }));
    if (points.some((k) => k.ease !== "linear")) warn("keyframe-curves", "Keyframe curve shapes were approximated.");
    read.delete(from);
  };
  map("KFTypePositionX", "transform.x");
  map("KFTypePositionY", "transform.y", (v) => -v);
  map("KFTypeRotation", "transform.rotation");
  map("KFTypeGlobalAlpha", "opacity", (v) => Math.max(0, Math.min(1, v)));
  map("KFTypeAlpha", "opacity", (v) => Math.max(0, Math.min(1, v)));
  map("KFTypeVolume", "volume", (v) => Math.max(0, v));
  // Scale: one shared track when both axes move together, else one per axis.
  const sx = read.get("KFTypeScaleX") || read.get("KFTypeScale");
  const sy = read.get("KFTypeScaleY");
  const uniform = sx && (!sy || (sx.length === sy.length && sx.every((k, i) => k.t === sy[i].t && Math.abs(k.v - sy[i].v) < 1e-6)));
  if (uniform) {
    map(read.has("KFTypeScaleX") ? "KFTypeScaleX" : "KFTypeScale", "transform.scale");
    read.delete("KFTypeScaleY");
  } else {
    map("KFTypeScaleX", "transform.scaleX");
    map("KFTypeScaleY", "transform.scaleY");
  }
  if (read.size) warn("keyframes", `Some keyframes were not converted (${[...read.keys()].map((k) => k.replace(/^KFType/, "")).join(", ")}).`);
  return out;
}

function indexById(list) {
  const map = new Map();
  for (const item of arr(list)) if (item && item.id != null) map.set(String(item.id), item);
  return map;
}

function matchTransitionId(name) {
  const key = String(name || "").trim().toLowerCase();
  if (!key) return null;
  const all = listEffects("transition");
  const hit = all.find((e) => e.name.toLowerCase() === key) || all.find((e) => e.id === key.replace(/\s+/g, "-"));
  return hit ? hit.id : null;
}

export function mapRatio(canvasConfig) {
  const raw = String(canvasConfig?.ratio ?? "original");
  return RATIO_MAP[raw] || (raw === "original" ? "original" : "custom");
}

export function draftToProject(draft, options = {}) {
  if (!isObj(draft)) throw new Error("Not a CapCut draft: expected a JSON object.");
  if (!Array.isArray(draft.tracks) || !isObj(draft.materials)) throw new Error("Not a CapCut draft: missing tracks or materials.");
  const { meta = null, draftDir = "", fileUrl = toFileUrl, imageDuration = 5 * US } = options;
  const now = options.now ?? Date.now();
  const warnings = [];
  const warned = new Set();
  const warn = (code, message) => {
    if (warned.has(`${code}:${message}`)) return;
    warned.add(`${code}:${message}`);
    warnings.push({ code, message });
  };
  const counts = { video: 0, image: 0, audio: 0, text: 0, sticker: 0, skipped: 0, tracks: 0, markers: 0, transitions: 0 };

  const M = draft.materials;
  const byId = {
    videos: indexById(M.videos),
    images: indexById(M.images),
    audios: indexById(M.audios),
    texts: indexById(M.texts),
    stickers: indexById(M.stickers),
    speeds: indexById(M.speeds),
    transitions: indexById(M.transitions),
    fades: indexById(M.audio_fades),
    textTemplates: indexById(M.text_templates),
    drafts: indexById(M.drafts),
  };

  const name = String(options.name || draft.name || meta?.draft_name || "Imported draft").trim() || "Imported draft";
  const cc = isObj(draft.canvas_config) ? draft.canvas_config : {};
  const fps = num(draft.fps, 30) > 0 ? Math.round(num(draft.fps, 30) * 1000) / 1000 : 30;
  const project = createProject({ name, ratio: "16:9", fps });
  project.id = uid("prj");
  const tCreate = num(meta?.tm_draft_create) ? Math.round(num(meta.tm_draft_create) / 1000) : num(draft.create_time) > 1e10 ? Math.round(num(draft.create_time) / 1000) : num(draft.create_time) > 0 ? num(draft.create_time) * 1000 : now;
  const tModify = num(meta?.tm_draft_modified) ? Math.round(num(meta.tm_draft_modified) / 1000) : num(draft.update_time) > 1e10 ? Math.round(num(draft.update_time) / 1000) : num(draft.update_time) > 0 ? num(draft.update_time) * 1000 : tCreate;
  project.createdAt = tCreate;
  project.updatedAt = Math.max(tCreate, tModify);

  // ---------------------------------------------------------------- materials
  const materialCache = new Map(); // `${list}:${id}` -> openedit material (or null when unsupported)
  const mediaPaths = [];
  const rememberPath = (p) => {
    if (p && !mediaPaths.includes(p)) mediaPaths.push(p);
  };

  function mediaMaterial(entry, list) {
    const key = `${list}:${entry.id}`;
    if (materialCache.has(key)) return materialCache.get(key);
    const path = resolveDraftPath(entry.path || entry.media_path, draftDir);
    const base = {
      name: entry.material_name || entry.name || (path ? path.split("/").pop() : list),
      path,
      width: num(entry.width),
      height: num(entry.height),
      size: num(entry.size, 0) || undefined,
      imported: true,
      addedAt: now,
    };
    let material;
    const photo = list === "images" || entry.type === "photo" || entry.type === "image";
    if (list === "audios") {
      material = createMaterial("audio", { ...base, duration: roundUs(entry.duration), hasAudio: true });
      counts.audio += 1;
    } else if (photo) {
      material = createMaterial("image", { ...base });
      counts.image += 1;
    } else {
      material = createMaterial("video", { ...base, duration: roundUs(entry.duration), hasAudio: entry.has_audio !== false, fps: num(entry.fps, 0) || undefined, rotation: 0 });
      counts.video += 1;
    }
    for (const k of Object.keys(material)) if (material[k] === undefined) delete material[k];
    project.materials[material.id] = material;
    rememberPath(path);
    materialCache.set(key, material);
    return material;
  }

  function textMaterial(entry) {
    const key = `texts:${entry.id}`;
    if (materialCache.has(key)) return materialCache.get(key);
    const { text, style } = parseTextMaterial(entry);
    const material = createMaterial("text", { name: (text || "Text").replace(/\s+/g, " ").slice(0, 30) || "Text", text, style });
    project.materials[material.id] = material;
    counts.text += 1;
    materialCache.set(key, material);
    return material;
  }

  function stickerMaterial(entry) {
    const key = `stickers:${entry.id}`;
    if (materialCache.has(key)) return materialCache.get(key);
    const path = resolveDraftPath(entry.path || entry.local_path || "", draftDir);
    let material = null;
    if (path && /\.(png|jpe?g|gif|webp|svg)$/i.test(path)) {
      material = createMaterial("sticker", { name: entry.name || path.split("/").pop(), path, src: fileUrl(path) });
      project.materials[material.id] = material;
      rememberPath(path);
      counts.sticker += 1;
    } else {
      warn("sticker-cloud", `Sticker "${entry.name || entry.resource_id || entry.id}" is a cloud resource with no local file and was skipped.`);
    }
    materialCache.set(key, material);
    return material;
  }

  // ------------------------------------------------------------------- tracks
  const draftTracks = arr(draft.tracks);
  const converted = []; // { track, group, order }
  let mainAssigned = false;

  draftTracks.forEach((dt, order) => {
    const type = String(dt?.type || "");
    let kind = null;
    if (type === "video") kind = "video";
    else if (type === "audio") kind = "audio";
    else if (type === "text" || type === "text_to_video_text") kind = "text";
    else if (type === "sticker") kind = "sticker";
    else if (["effect", "filter", "adjust"].includes(type)) {
      if (arr(dt.segments).length) {
        warn(`track-${type}`, `${arr(dt.segments).length} ${type} segment(s) were not converted (CapCut ${type} resources are not portable).`);
        counts.skipped += arr(dt.segments).length;
      }
      return;
    } else {
      if (arr(dt?.segments).length) warn("track-unknown", `Track type "${type}" is not supported and was skipped.`);
      return;
    }

    const track = createTrack(kind, { name: dt.name || undefined });
    if (!track.name) delete track.name;
    if (kind === "video" && !mainAssigned && num(dt.flag) !== 2) {
      track.main = true;
      mainAssigned = true;
    }

    for (const ds of arr(dt.segments)) {
      const seg = convertSegment(ds, kind);
      if (seg) track.segments.push(seg);
    }
    if (track.segments.length === 0 && !track.main) return;
    converted.push({ track, kind, order });
  });

  function refs(ds) {
    return arr(ds.extra_material_refs).map(String);
  }

  function convertSegment(ds, kind) {
    const mid = String(ds.material_id ?? "");
    const target = ds.target_timerange || {};
    const source = ds.source_timerange || {};
    let start = roundUs(target.start);
    let duration = roundUs(target.duration);
    let sourceStart = roundUs(source.start);
    const sourceDuration = roundUs(source.duration);

    let material = null;
    if (kind === "video") {
      const entry = byId.videos.get(mid) || byId.images.get(mid);
      if (!entry) {
        if (byId.drafts.has(mid)) warn("compound", "Compound clips are not converted; their segments were skipped.");
        else warn("missing-material", `A video segment points at an unknown material (${mid}) and was skipped.`);
        counts.skipped += 1;
        return null;
      }
      material = mediaMaterial(entry, byId.images.has(mid) && !byId.videos.has(mid) ? "images" : "videos");
    } else if (kind === "audio") {
      const entry = byId.audios.get(mid);
      if (!entry) {
        warn("missing-material", `An audio segment points at an unknown material (${mid}) and was skipped.`);
        counts.skipped += 1;
        return null;
      }
      material = mediaMaterial(entry, "audios");
    } else if (kind === "text") {
      const entry = byId.texts.get(mid);
      if (!entry) {
        if (byId.textTemplates.has(mid)) warn("text-template", "Text templates are not converted and were skipped.");
        else warn("missing-material", `A text segment points at an unknown material (${mid}) and was skipped.`);
        counts.skipped += 1;
        return null;
      }
      material = textMaterial(entry);
    } else if (kind === "sticker") {
      const entry = byId.stickers.get(mid);
      if (!entry) {
        warn("missing-material", `A sticker segment points at an unknown material (${mid}) and was skipped.`);
        counts.skipped += 1;
        return null;
      }
      material = stickerMaterial(entry);
      if (!material) {
        counts.skipped += 1;
        return null;
      }
    }
    if (!material) return null;
    if (duration <= 0) duration = material.kind === "image" ? imageDuration : sourceDuration;
    if (duration <= 0) {
      counts.skipped += 1;
      return null;
    }

    // Speed: the explicit field, else the speeds material, else source/target length.
    let speed = num(ds.speed, 0);
    const speedMat = refs(ds).map((r) => byId.speeds.get(r)).find(Boolean);
    if (speedMat) {
      if (speedMat.mode === 1 || speedMat.mode === "curve" || (isObj(speedMat.curve_speed) && arr(speedMat.curve_speed.speed_points || speedMat.curve_speed.points).length)) {
        warn("curve-speed", "Curve speed was not converted; the clip plays at its average speed.");
        speed = sourceDuration > 0 && duration > 0 ? sourceDuration / duration : 1;
      } else if (num(speedMat.speed) > 0) speed = num(speedMat.speed);
    }
    if (!(speed > 0)) speed = sourceDuration > 0 && duration > 0 && kind !== "text" && kind !== "sticker" ? sourceDuration / duration : 1;
    speed = Math.max(0.1, Math.min(100, Math.round(speed * 10000) / 10000));
    if (material.kind === "image" || kind === "text" || kind === "sticker") {
      speed = 1;
      sourceStart = 0;
    }

    const fields = { start, duration, sourceStart, speed, reverse: !!ds.reverse };
    if (kind === "video" || kind === "audio") fields.volume = Math.max(0, num(ds.volume, 1));
    if (ds.visible === false) fields.hidden = true;

    if (kind !== "audio") Object.assign(fields, transformFromClip(ds.clip));

    // Fades from audio_fades.
    const fade = refs(ds).map((r) => byId.fades.get(r)).find(Boolean);
    if (fade && (kind === "audio" || kind === "video")) {
      fields.fadeIn = roundUs(fade.fade_in_duration);
      fields.fadeOut = roundUs(fade.fade_out_duration);
    }

    // Transition into the next clip (stored on the left clip).
    const tr = refs(ds).map((r) => byId.transitions.get(r)).find(Boolean);
    if (tr && kind === "video") {
      const id = matchTransitionId(tr.name);
      if (id) {
        fields.transition = { id, duration: roundUs(tr.duration) || 500000 };
        counts.transitions += 1;
      } else warn("transition", `Transition "${tr.name || tr.effect_id}" has no Openedit equivalent and was dropped.`);
    }

    const keyframes = keyframesFromSegment(ds.common_keyframes, duration, warn);
    if (Object.keys(keyframes).length) {
      // Keyframed scale replaces the static one, so the other axis must not
      // still carry the static non-uniform values.
      if (keyframes["transform.scale"] && fields.transform) Object.assign(fields.transform, { scaleX: 1, scaleY: 1 });
      if ((keyframes["transform.scaleX"] || keyframes["transform.scaleY"]) && fields.transform?.scale !== 1) {
        const t = fields.transform;
        Object.assign(t, { scaleX: t.scaleX * t.scale, scaleY: t.scaleY * t.scale, scale: 1 });
      }
      fields.keyframes = keyframes;
    } else if (arr(ds.keyframe_refs).length) warn("keyframes", "Keyframes in the old draft format were not converted.");
    if (kind === "video" && refs(ds).some((r) => M.video_effects && arr(M.video_effects).some((e) => String(e.id) === r))) warn("effects", "Clip effects were not converted.");
    if (kind === "video" && refs(ds).some((r) => arr(M.common_mask).some((e) => String(e.id) === r))) warn("masks", "Masks were not converted.");
    if (kind === "video" && refs(ds).some((r) => arr(M.material_animations).some((e) => String(e.id) === r))) warn("animations", "Clip animations were not converted.");

    counts.segments = (counts.segments || 0) + 1;
    return createSegment(material, fields);
  }

  // Order: text/sticker on top (later draft track = higher), overlay video, main, audio at the bottom.
  const group = (c) => (c.kind === "audio" ? 3 : c.track.main ? 2 : c.kind === "video" ? 1 : 0);
  converted.sort((a, b) => group(a) - group(b) || b.order - a.order);
  project.tracks = converted.map((c) => c.track);
  counts.tracks = project.tracks.length;
  if (!project.tracks.some((t) => t.main)) {
    const main = createTrack("video", { main: true });
    const at = project.tracks.findIndex((t) => t.kind === "audio");
    project.tracks.splice(at < 0 ? project.tracks.length : at, 0, main);
  }

  // The main track is gap-free and transitions overlap neighbours.
  const main = project.tracks.find((t) => t.main);
  main.segments.sort((a, b) => a.start - b.start);
  let gap = false;
  let cursor = 0;
  for (const s of main.segments) {
    if (s.start > cursor + 1000) gap = true;
    cursor = Math.max(cursor, s.start + s.duration);
  }
  if (gap) warn("main-gaps", "The main track had gaps; Openedit's magnetic main track closed them.");
  reflowMain(project);

  // ------------------------------------------------------------------- canvas
  const ratio = mapRatio(cc);
  let width = Math.round(num(cc.width));
  let height = Math.round(num(cc.height));
  if (!(width > 0 && height > 0)) {
    const first = main.segments.map((s) => project.materials[s.materialId]).find((m) => m && m.width > 0 && m.height > 0);
    if (ratio !== "original" && RATIOS[ratio]) [width, height] = RATIOS[ratio];
    else if (first) [width, height] = [first.width, first.height];
    else [width, height] = [1920, 1080];
  }
  width -= width % 2;
  height -= height % 2;
  // A custom size keeps its width and height; the ratio menu shows the preset
  // with the same shape, or "Original".
  const shaped = ratio === "custom" ? Object.keys(RATIOS).find((key) => Math.abs(RATIOS[key][0] / RATIOS[key][1] - width / height) < 0.005) : null;
  project.canvas = { ...project.canvas, width, height, ratio: ratio === "custom" ? shaped || "original" : ratio };
  const bgCanvas = arr(M.canvases)[0];
  if (bgCanvas) {
    if (num(bgCanvas.blur) > 0) project.canvas.background = { type: "blur", color: "#000000", blur: Math.min(1, num(bgCanvas.blur)), image: null };
    else if (hexFromColor(bgCanvas.color)) project.canvas.background = { type: "color", color: hexFromColor(bgCanvas.color), blur: 0, image: null };
  }

  // ------------------------------------------------------------------ markers
  for (const group of arr(M.time_marks)) {
    for (const item of arr(group?.mark_items)) {
      const time = roundUs(item?.time_range?.start);
      project.markers.push({ id: uid("mrk"), time, label: String(item?.title || ""), color: hexFromColor(item?.color, "#f5a623") });
      counts.markers += 1;
    }
  }

  if (arr(M.video_effects).length) warn("effects", `${arr(M.video_effects).length} effect(s) were not converted (CapCut effect resources are not portable).`);

  const result = normalizeProject(project);
  result.importedFrom = { app: "capcut", draftId: draft.id || null, version: draft.new_version || draft.version || null };
  return { project: result, warnings, stats: counts, mediaPaths };
}
