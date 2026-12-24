"use strict";
// Pure export helpers: option validation and FFmpeg argument builders.

const path = require("node:path");

const US = 1_000_000;

// ProRes flavours: id → prores_ks profile number, VideoToolbox profile name,
// approximate data rate in Mbps at 1920×1080 30 fps (for size estimates).
const PRORES = {
  prores422: { ks: "2", vt: "standard", mbps: 147 },
  prores422lt: { ks: "1", vt: "lt", mbps: 102 },
  prores422hq: { ks: "3", vt: "hq", mbps: 220 },
  prores422proxy: { ks: "0", vt: "proxy", mbps: 45 },
  prores4444: { ks: "4", vt: "4444", mbps: 330 },
  prores4444xq: { ks: "5", vt: "xq", mbps: 500 },
};
const PRORES_444 = new Set(["prores4444", "prores4444xq"]);
const ALPHA_CODECS = new Set(["prores4444", "prores4444xq", "hevc"]);
const RATE_CONTROLS = ["cbr", "abr", "vbr"];
const I420_CODECS = new Set(["h264", "hevc", "av1", "vp9"]);

const VIDEO_FORMATS = {
  mp4: { ext: ".mp4", muxer: "mp4", codecs: ["h264", "hevc", "av1"] },
  mov: { ext: ".mov", muxer: "mov", codecs: ["h264", "hevc", ...Object.keys(PRORES)] },
  webm: { ext: ".webm", muxer: "webm", codecs: ["vp9"] },
  gif: { ext: ".gif", muxer: "gif", codecs: ["gif"] },
};
const AUDIO_FORMATS = {
  mp3: { ext: ".mp3" },
  wav: { ext: ".wav" },
  aac: { ext: ".m4a" },
  flac: { ext: ".flac" },
};
const CODEC_ALIASES = {
  h264: "h264", avc: "h264", "h.264": "h264", x264: "h264",
  hevc: "hevc", h265: "hevc", "h.265": "hevc",
  prores: "prores422", prores422: "prores422", "prores-422": "prores422",
  prores422lt: "prores422lt", prores422hq: "prores422hq", prores422proxy: "prores422proxy",
  prores4444: "prores4444", "prores-4444": "prores4444", prores4444xq: "prores4444xq",
  av1: "av1", vp9: "vp9", gif: "gif",
};
const DEFAULT_FORMAT_FOR_CODEC = { h264: "mp4", hevc: "mp4", av1: "mp4", vp9: "webm", gif: "gif", ...Object.fromEntries(Object.keys(PRORES).map((k) => [k, "mov"])) };
const EXT_FORMAT = { ".mp4": "mp4", ".m4v": "mp4", ".mov": "mov", ".webm": "webm", ".gif": "gif", ".mp3": "mp3", ".wav": "wav", ".m4a": "aac", ".aac": "aac", ".flac": "flac" };

const BITRATE_MODES = ["recommended", "low", "high", "custom"];

function fail(message) {
  const e = new Error(message);
  e.validation = true;
  throw e;
}

function projectDuration(project) {
  let end = 0;
  for (const track of (project && project.tracks) || []) {
    for (const s of track.segments || []) end = Math.max(end, (Number(s.start) || 0) + (Number(s.duration) || 0));
  }
  return end;
}

// "recommended" | "low" | "high" | number (kbps) | { mode, kbps } → { mode, kbps? }
function normalizeBitrate(value) {
  if (value == null || value === "") return { mode: "recommended" };
  if (typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))) {
    const kbps = Math.round(Number(value));
    if (!(kbps >= 32 && kbps <= 500000)) fail("Custom bitrate must be between 32 and 500000 kbps");
    return { mode: "custom", kbps };
  }
  if (typeof value === "string") {
    if (!BITRATE_MODES.includes(value) || value === "custom") fail(`Unknown bitrate mode: ${value}`);
    return { mode: value };
  }
  if (typeof value === "object") {
    const mode = value.mode || (value.kbps ? "custom" : "recommended");
    if (!BITRATE_MODES.includes(mode)) fail(`Unknown bitrate mode: ${mode}`);
    const rc = value.rc ? String(value.rc).toLowerCase() : null;
    if (rc && !RATE_CONTROLS.includes(rc)) fail(`Unknown rate control: ${value.rc}`);
    if (mode === "custom") return { ...normalizeBitrate(Number(value.kbps)), ...(rc ? { rc } : {}) };
    return { mode, ...(rc ? { rc } : {}) };
  }
  return fail("Invalid bitrate");
}

// Common NTSC rates as exact rationals.
function fpsRational(fps) {
  const ntsc = { 23.976: "24000/1001", 29.97: "30000/1001", 59.94: "60000/1001", 47.952: "48000/1001", 119.88: "120000/1001" };
  const key = Math.round(fps * 1000) / 1000;
  if (ntsc[key]) return ntsc[key];
  if (Number.isInteger(fps)) return String(fps);
  return String(Math.round(fps * 1000) / 1000);
}

// Validates and fills export options. Returns the object export.job() hands the renderer.
function normalizeExportOptions(raw) {
  if (!raw || typeof raw !== "object") fail("Export options are required");
  const { project } = raw;
  if (!project || typeof project !== "object" || !Array.isArray(project.tracks)) fail("Export needs a project");
  if (typeof raw.path !== "string" || !path.isAbsolute(raw.path)) fail("Export path must be an absolute file path");

  const extFormat = EXT_FORMAT[path.extname(raw.path).toLowerCase()];
  let codec = raw.codec ? CODEC_ALIASES[String(raw.codec).toLowerCase()] : null;
  if (raw.codec && !codec) fail(`Unsupported codec: ${raw.codec}`);
  let format = raw.format ? String(raw.format).toLowerCase() : null;
  if (format === "m4a") format = "aac";
  if (format && !VIDEO_FORMATS[format] && !AUDIO_FORMATS[format]) fail(`Unsupported format: ${raw.format}`);
  const audioOnly = Boolean(raw.audioOnly) || Boolean(format && AUDIO_FORMATS[format]);

  if (audioOnly) {
    if (!format || !AUDIO_FORMATS[format]) format = extFormat && AUDIO_FORMATS[extFormat] ? extFormat : null;
    if (!format) fail("Audio-only export needs format mp3, wav, aac or flac");
    codec = null;
  } else {
    if (!format) format = raw.alpha ? "mov" : codec ? DEFAULT_FORMAT_FOR_CODEC[codec] : extFormat && VIDEO_FORMATS[extFormat] ? extFormat : "mp4";
    if (!codec) codec = VIDEO_FORMATS[format].codecs[0];
    if (!VIDEO_FORMATS[format].codecs.includes(codec)) fail(`${codec} cannot be written to .${format}`);
    if (raw.alpha) {
      if (!ALPHA_CODECS.has(codec)) fail(`${codec} has no alpha channel`);
      if (format !== "mov") fail("Alpha export needs the .mov format");
    }
  }

  let filePath = raw.path;
  const wantExt = (audioOnly ? AUDIO_FORMATS : VIDEO_FORMATS)[format].ext;
  const haveExt = path.extname(filePath).toLowerCase();
  if (!haveExt) filePath += wantExt;
  else if (EXT_FORMAT[haveExt] !== format && !(format === "aac" && haveExt === ".aac")) filePath = filePath.slice(0, -haveExt.length) + wantExt;

  const fps = Number(raw.fps || project.fps || 30);
  if (!(fps >= 1 && fps <= 240)) fail("fps must be between 1 and 240");

  let width = 0;
  let height = 0;
  if (!audioOnly) {
    width = Math.round(Number(raw.width || (project.canvas && project.canvas.width)));
    height = Math.round(Number(raw.height || (project.canvas && project.canvas.height)));
    if (!(width >= 16 && height >= 16 && width <= 8192 && height <= 8192)) fail("Export size must be between 16 and 8192 pixels");
    // 4:2:0 / 4:2:2 encoders need even dimensions.
    width -= width % 2;
    height -= height % 2;
  }

  // The export window may hand over 4:2:0 frames it converted on the GPU,
  // which is less than half the data of RGBA. Only for 4:2:0 outputs.
  const i420 = raw.pixels === "i420" && !audioOnly && !raw.alpha && I420_CODECS.has(codec);

  const total = projectDuration(project);
  let start = 0;
  let end = total;
  if (raw.range) {
    start = Math.max(0, Math.round(Number(raw.range.start) || 0));
    end = raw.range.end == null ? total : Math.round(Number(raw.range.end));
  }
  if (!(end > start)) fail("Nothing to export: the range is empty");
  const duration = end - start;
  const frames = audioOnly ? 0 : Math.max(1, Math.round((duration * fps) / US));

  return {
    project,
    path: filePath,
    width,
    height,
    fps,
    codec,
    format,
    audioOnly,
    bitrate: normalizeBitrate(raw.bitrate),
    range: { start, end },
    duration,
    frames,
    // Extra renderer hints passed through untouched.
    ...(raw.includeAudio === false ? { includeAudio: false } : {}),
    ...(raw.alpha !== undefined && !audioOnly ? { alpha: Boolean(raw.alpha) } : {}),
    ...(raw.cover ? { cover: raw.cover } : {}),
    ...(raw.unique ? { unique: true } : {}),
    ...(i420 ? { pixels: "i420" } : {}),
  };
}

function recommendedKbps(codec, width, height, fps) {
  const bpp = { h264: 0.12, hevc: 0.075, vp9: 0.085 }[codec] || 0.12;
  return Math.max(500, Math.round((width * height * Math.min(fps, 60) * bpp) / 1000));
}

function videoKbps(options) {
  const { bitrate, codec, width, height, fps } = options;
  if (bitrate.mode === "custom") return bitrate.kbps;
  const base = recommendedKbps(codec, width, height, fps);
  return Math.round(base * ({ low: 0.5, high: 2 }[bitrate.mode] || 1));
}

// VBR (default): target with a 1.5× ceiling. ABR: target only. CBR: fixed.
function rateControl(args, kbps, rc = "vbr", encoder = "") {
  args.push("-b:v", `${kbps}k`);
  if (rc === "abr") return;
  if (rc === "cbr") {
    if (encoder.endsWith("_videotoolbox")) args.push("-constant_bit_rate", "1");
    else {
      args.push("-minrate", `${kbps}k`, "-maxrate", `${kbps}k`, "-bufsize", `${kbps * 2}k`);
      if (encoder === "libx264") args.push("-x264-params", "nal-hrd=cbr");
    }
    return;
  }
  args.push("-maxrate", `${Math.round(kbps * 1.5)}k`, "-bufsize", `${kbps * 2}k`);
}

const BT709 = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];

function yuvFilter(pixFmt) {
  return `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=${pixFmt}`;
}

// Picks the encoder for a codec. env: { platform, arch, encoders: Set<string> }
function pickEncoder(codec, env = {}) {
  const has = (name) => !env.encoders || env.encoders.has(name);
  const mac = (env.platform || process.platform) === "darwin";
  if (codec === "h264") return mac && has("h264_videotoolbox") && !env.software ? "h264_videotoolbox" : "libx264";
  if (codec === "hevc") {
    if (mac && has("hevc_videotoolbox") && !env.software) return "hevc_videotoolbox";
    if (has("libx265")) return "libx265";
    return fail("No HEVC encoder available");
  }
  if (PRORES[codec]) {
    // The hardware encoder is several times faster for the 4:2:2 flavours;
    // 4444 stays in prores_ks, which keeps straight alpha exactly.
    if (!PRORES_444.has(codec) && mac && env.encoders && env.encoders.has("prores_videotoolbox") && !env.software) return "prores_videotoolbox";
    return "prores_ks";
  }
  if (codec === "av1") {
    if (has("libsvtav1")) return "libsvtav1";
    if (has("libaom-av1")) return "libaom-av1";
    return fail("No AV1 encoder available");
  }
  if (codec === "vp9") return "libvpx-vp9";
  if (codec === "gif") return "ffv1"; // lossless intermediate, converted to GIF on finish
  return fail(`Unsupported codec: ${codec}`);
}

// Output codec options for the frame encoder (excluding input and output file).
function videoCodecArgs(options, env = {}) {
  const encoder = pickEncoder(options.codec, env);
  const { mode, rc } = options.bitrate;
  const arm = (env.arch || process.arch) === "arm64";
  const args = ["-c:v", encoder];
  if (options.codec === "hevc" && options.alpha) {
    if (encoder !== "hevc_videotoolbox") return fail("HEVC with alpha needs the macOS hardware encoder");
    // VideoToolbox expects premultiplied alpha.
    args.push("-vf", "format=gbrap,premultiply=inplace=1,format=bgra", "-pix_fmt", "bgra", "-alpha_quality", "0.9", "-allow_sw", "1", "-tag:v", "hvc1");
    if (mode !== "custom" && arm) args.push("-q:v", String({ recommended: 65, low: 50, high: 80 }[mode]));
    else rateControl(args, videoKbps(options), rc, encoder);
    return { encoder, args };
  }
  switch (encoder) {
    case "libx264": {
      args.push("-preset", "fast", "-profile:v", "high", "-vf", yuvFilter("yuv420p"), "-pix_fmt", "yuv420p");
      if (mode === "custom") rateControl(args, options.bitrate.kbps, rc, encoder);
      else args.push("-crf", String({ recommended: 20, low: 26, high: 16 }[mode]));
      args.push(...BT709);
      break;
    }
    case "libx265": {
      args.push("-preset", "fast", "-vf", yuvFilter("yuv420p"), "-pix_fmt", "yuv420p", "-tag:v", "hvc1");
      if (mode === "custom") rateControl(args, options.bitrate.kbps, rc, encoder);
      else args.push("-crf", String({ recommended: 24, low: 30, high: 19 }[mode]));
      args.push(...BT709);
      break;
    }
    case "h264_videotoolbox":
    case "hevc_videotoolbox": {
      args.push("-vf", yuvFilter("yuv420p"), "-pix_fmt", "yuv420p", "-allow_sw", "1");
      if (encoder === "h264_videotoolbox") args.push("-profile:v", "high");
      else args.push("-profile:v", "main", "-tag:v", "hvc1");
      // Constant-quality mode exists on Apple Silicon only; Intel Macs get a bitrate.
      if (mode !== "custom" && arm) args.push("-q:v", String({ recommended: 65, low: 50, high: 80 }[mode]));
      else rateControl(args, videoKbps(options), rc, encoder);
      args.push("-g", String(Math.max(1, Math.round(options.fps * 2))), ...BT709);
      break;
    }
    case "prores_ks": {
      const full = PRORES_444.has(options.codec);
      // 4444 carries an alpha plane unless it was explicitly turned off.
      const alpha = full && options.alpha !== false;
      const pix = full ? (alpha ? "yuva444p10le" : "yuv444p10le") : "yuv422p10le";
      args.push("-profile:v", PRORES[options.codec].ks, "-vendor", "apl0", "-vf", yuvFilter(pix), "-pix_fmt", pix, ...BT709);
      if (alpha) args.push("-alpha_bits", "8");
      break;
    }
    case "prores_videotoolbox":
      args.push("-profile:v", PRORES[options.codec].vt, "-allow_sw", "1", "-vf", yuvFilter("p210le"), "-pix_fmt", "p210le", ...BT709);
      break;
    case "libsvtav1":
    case "libaom-av1": {
      args.push("-vf", yuvFilter("yuv420p"), "-pix_fmt", "yuv420p");
      if (encoder === "libsvtav1") args.push("-preset", "11");
      else args.push("-cpu-used", "8", "-row-mt", "1");
      if (mode === "custom") args.push("-b:v", `${options.bitrate.kbps}k`);
      else args.push("-crf", String({ recommended: 35, low: 45, high: 27 }[mode]), ...(encoder === "libaom-av1" ? ["-b:v", "0"] : []));
      args.push("-g", String(Math.max(1, Math.round(options.fps * 2))), ...BT709);
      break;
    }
    case "libvpx-vp9": {
      args.push("-vf", yuvFilter("yuv420p"), "-pix_fmt", "yuv420p", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4");
      if (mode === "custom") args.push("-b:v", `${options.bitrate.kbps}k`);
      else args.push("-crf", String({ recommended: 32, low: 40, high: 24 }[mode]), "-b:v", "0");
      args.push(...BT709);
      break;
    }
    case "ffv1":
      args.push("-pix_fmt", "bgra", "-level", "3");
      break;
    default:
      break;
  }
  return { encoder, args };
}

// Bytes of one frame handed over by the export window.
function frameBytes(options) {
  const pixels = options.width * options.height;
  return options.pixels === "i420" ? (pixels * 3) / 2 : pixels * 4;
}

// Frame encoder: raw RGBA (or BT.709 limited-range I420) on stdin → video-only
// intermediate file.
function frameEncoderArgs(options, output, env = {}) {
  const { args: codecArgs, encoder } = videoCodecArgs(options, env);
  const muxer = options.codec === "gif" ? "matroska" : VIDEO_FORMATS[options.format].muxer;
  return {
    encoder,
    args: [
      "-hide_banner", "-v", "error", "-y",
      "-f", "rawvideo",
      ...(options.pixels === "i420" ? ["-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"] : ["-pix_fmt", "rgba"]),
      "-s", `${options.width}x${options.height}`, "-r", fpsRational(options.fps), "-i", "-",
      "-an", ...codecArgs, "-f", muxer, output,
    ],
  };
}

function audioKbps(options, base) {
  const mode = options.bitrate.mode;
  return { low: Math.round(base * 0.67), high: 320 }[mode] || base;
}

function rawAudioInput(audio, durationUs) {
  const args = ["-f", "f32le", "-ar", String(audio.sampleRate), "-ac", String(audio.channels)];
  if (durationUs) args.push("-t", (durationUs / US).toFixed(6));
  args.push("-i", audio.file);
  return args;
}

// Audio codec options for a video container.
function videoAudioCodecArgs(options) {
  if (options.format === "webm") return ["-c:a", "libopus", "-b:a", `${audioKbps(options, 160)}k`, "-ar", "48000"];
  if (PRORES[options.codec]) return ["-c:a", "pcm_s16le"];
  return ["-c:a", "aac", "-b:a", `${audioKbps(options, 192)}k`];
}

// Final step for video formats (not GIF): copy the encoded video, add audio if any.
function muxArgs(options, videoFile, audio, output) {
  const args = ["-hide_banner", "-v", "error", "-y", "-i", videoFile];
  if (audio) args.push(...rawAudioInput(audio, options.duration));
  args.push("-map", "0:v:0");
  if (audio) args.push("-map", "1:a:0");
  args.push("-c:v", "copy");
  if (audio) args.push(...videoAudioCodecArgs(options));
  if (options.format === "mp4" || options.format === "mov") args.push("-movflags", "+faststart");
  args.push("-f", VIDEO_FORMATS[options.format].muxer, output);
  return args;
}

function gifPaletteArgs(intermediate, palette) {
  return ["-hide_banner", "-v", "error", "-y", "-i", intermediate, "-vf", "palettegen=stats_mode=diff:max_colors=256", "-frames:v", "1", "-update", "1", "-f", "image2", palette];
}

function gifEncodeArgs(intermediate, palette, output) {
  return ["-hide_banner", "-v", "error", "-y", "-i", intermediate, "-i", palette,
    "-lavfi", "[0:v][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle", "-loop", "0", "-f", "gif", output];
}

function audioOnlyArgs(options, audio, output) {
  const args = ["-hide_banner", "-v", "error", "-y", ...rawAudioInput(audio, options.duration), "-vn"];
  const custom = options.bitrate.mode === "custom" ? options.bitrate.kbps : null;
  switch (options.format) {
    case "mp3":
      args.push("-c:a", "libmp3lame", "-b:a", `${Math.min(320, custom || audioKbps(options, 192))}k`, "-f", "mp3");
      break;
    case "wav":
      args.push("-c:a", options.bitrate.mode === "high" ? "pcm_s24le" : "pcm_s16le", "-f", "wav");
      break;
    case "aac": {
      args.push("-c:a", "aac", "-b:a", `${custom || audioKbps(options, 192)}k`);
      if (path.extname(options.path).toLowerCase() === ".aac") args.push("-f", "adts");
      else args.push("-movflags", "+faststart", "-f", "ipod");
      break;
    }
    case "flac":
      args.push("-c:a", "flac", "-f", "flac");
      break;
    default:
      fail(`Unsupported audio format: ${options.format}`);
  }
  args.push(output);
  return args;
}

// ------------------------------------------------------------- source frames

// Sources whose transfer function the 8-bit RGB pipe would not tone-map the
// way the preview does; the exporter seeks a <video> element for these.
const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);
const DECODE_PREROLL_US = US;
const DECODE_EPSILON_US = 500;

// Which YUV → RGB matrix and range a stream uses. Untagged video follows the
// browser's convention: BT.709 for HD, BT.601 below.
function sourceColor(info = {}) {
  const space = String(info.colorSpace || "").toLowerCase();
  let matrix = "bt709";
  if (space === "bt709") matrix = "bt709";
  else if (space === "smpte170m" || space === "bt470bg" || space === "smpte240m") matrix = "bt601";
  else if (space.startsWith("bt2020")) matrix = "bt2020";
  else matrix = (Number(info.height) || 0) >= 720 || (Number(info.width) || 0) >= 1280 ? "bt709" : "bt601";
  const full = info.colorRange === "pc" || /^yuvj/.test(info.pixFmt || "");
  return { matrix, range: full ? "pc" : "tv" };
}

// Pixel layout to hand frames over in. 4:2:0 sources stay planar YUV (under
// half the bytes of RGBA, and converted by the GPU the same way the preview's
// video is); anything with more colour detail is converted to RGBA here.
function decodeFormat(info = {}, width, height) {
  const even = width % 2 === 0 && height % 2 === 0;
  if (!even) return "rgba";
  if (info.alpha) return "i420a";
  return /^(yuvj?420p|nv12|yuv420p10|p010)/.test(info.pixFmt || "") ? "i420" : "rgba";
}

function decodedBytes(format, width, height) {
  const pixels = width * height;
  return format === "i420" ? (pixels * 3) / 2 : format === "i420a" ? (pixels * 5) / 2 : pixels * 4;
}

const PIX_FMT = { i420: "yuv420p", i420a: "yuva420p", rgba: "rgba" };

// Decodes `input` from source time `start` (µs) as raw frames on stdout,
// sampled `rate` times per source second. Frame k is the picture on screen at
// start + k / rate (the last source frame at or before that instant), which is
// what a <video> element shows after seeking there.
function decodeArgs({ input, start = 0, rate, width, height, info = {}, format = "rgba" }) {
  if (!(rate > 0)) fail("Decode rate must be positive");
  if (!(width >= 2 && height >= 2)) fail("Decode size is too small");
  const pre = Math.min(start, DECODE_PREROLL_US);
  const seek = start - pre;
  const args = ["-hide_banner", "-v", "error", "-nostdin"];
  // Alpha in VP8/VP9 is only kept by the libvpx decoders.
  if (info.alpha && info.codec === "vp9") args.push("-c:v", "libvpx-vp9");
  if (info.alpha && info.codec === "vp8") args.push("-c:v", "libvpx");
  if (seek > 0) args.push("-ss", (seek / US).toFixed(6));
  args.push("-i", input, "-map", "0:v:0", "-an", "-sn", "-dn");
  const color = sourceColor(info);
  const shift = ((pre + DECODE_EPSILON_US) / US).toFixed(6);
  const scale = format === "rgba"
    ? `scale=${width}:${height}:in_color_matrix=${color.matrix}:in_range=${color.range}:out_range=pc:flags=bicubic`
    : `scale=${width}:${height}:in_range=${color.range}:out_range=${color.range}:flags=bicubic`;
  args.push("-vf", [
    "settb=AVTB",
    `setpts=PTS-${shift}/TB`,
    `fps=fps=${Number(rate.toFixed(6))}:round=up:start_time=0`,
    scale,
    `format=${PIX_FMT[format]}`,
  ].join(","));
  args.push("-f", "rawvideo", "-pix_fmt", PIX_FMT[format], "pipe:1");
  return args;
}

module.exports = {
  PRORES,
  HDR_TRANSFERS,
  sourceColor,
  decodeFormat,
  decodedBytes,
  decodeArgs,
  VIDEO_FORMATS,
  AUDIO_FORMATS,
  normalizeExportOptions,
  normalizeBitrate,
  recommendedKbps,
  videoKbps,
  fpsRational,
  frameBytes,
  pickEncoder,
  videoCodecArgs,
  frameEncoderArgs,
  muxArgs,
  gifPaletteArgs,
  gifEncodeArgs,
  audioOnlyArgs,
  projectDuration,
};
