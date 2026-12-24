"use strict";
// ffprobe → Openedit media object. parseProbe is pure (tested with sample JSON).

const path = require("node:path");
const fs = require("node:fs/promises");
const { ffprobePath, run } = require("./bins");

const US = 1_000_000;

const IMAGE_FORMATS = /(^|,)(image2|\w+_pipe|apng|gif|webp|heif|avif)(,|$)/;
const IMAGE_CODECS = new Set(["png", "mjpeg", "jpeg2000", "bmp", "tiff", "webp", "gif", "apng", "jpegls", "ppm", "pgm", "pam", "sgi", "targa", "dpx", "exr", "hdr", "qoi", "psd", "heif", "av1", "xbm", "pcx"]);
// Codecs Chromium (Electron) can decode in a <video> element.
const PLAYABLE_VIDEO = new Set(["h264", "vp8", "vp9", "av1", "theora", "hevc"]);
const PLAYABLE_AUDIO = new Set(["aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_f32le", "pcm_u8", "pcm_s24le", "pcm_s32le"]);
const PLAYABLE_CONTAINERS = /(^|,)(mov|mp4|matroska|webm|ogg|mp3|wav|flac|aac|adts)(,|$)/;
// 8-bit 4:2:0 only: 10-bit and 4:2:2/4:4:4 H.264/HEVC are not reliably decodable.
const PLAYABLE_PIX = new Set(["yuv420p", "yuvj420p", "nv12"]);

function rate(value) {
  if (!value || typeof value !== "string") return 0;
  const [n, d] = value.split("/").map(Number);
  if (!d) return Number.isFinite(n) ? n : 0;
  const r = n / d;
  return Number.isFinite(r) ? Math.round(r * 1000) / 1000 : 0;
}

function seconds(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Clockwise rotation in degrees (0, 90, 180, 270) the player applies.
function streamRotation(stream) {
  if (!stream) return 0;
  let deg = null;
  for (const side of stream.side_data_list || []) {
    if (side && side.rotation != null && Number.isFinite(Number(side.rotation))) {
      // ffprobe reports the display matrix rotation counter-clockwise.
      deg = -Number(side.rotation);
      break;
    }
  }
  if (deg == null && stream.tags && stream.tags.rotate != null) deg = Number(stream.tags.rotate);
  if (!Number.isFinite(deg)) return 0;
  return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
}

function isImage(format, video, audio, frames) {
  if (!video || audio) return false;
  const formatName = (format && format.format_name) || "";
  const codec = video.codec_name || "";
  if (/_pipe(,|$)|(^|,)image2(,|$)/.test(formatName)) return frames <= 1 || codec !== "gif";
  if (!IMAGE_CODECS.has(codec)) return false;
  if (!IMAGE_FORMATS.test(formatName)) return false;
  return frames <= 1;
}

// probe: parsed ffprobe JSON (-show_format -show_streams). extra: { path, size }.
function parseProbe(probe, { path: filePath = "", size } = {}) {
  const streams = (probe && probe.streams) || [];
  const format = (probe && probe.format) || {};
  const video = streams.find((s) => s.codec_type === "video" && !(s.disposition && s.disposition.attached_pic));
  const audio = streams.find((s) => s.codec_type === "audio");
  if (!video && !audio) throw new Error(`No video or audio streams in ${path.basename(filePath) || "file"}`);

  const frames = video ? Number(video.nb_frames || video.nb_read_frames || 0) : 0;
  const durationSec = seconds(format.duration) || seconds(video && video.duration) || seconds(audio && audio.duration);
  const kind = !video ? "audio" : isImage(format, video, audio, frames || (durationSec ? 2 : 1)) ? "image" : "video";

  const rotation = kind === "video" ? streamRotation(video) : 0;
  const codedWidth = video ? Number(video.width) || 0 : 0;
  const codedHeight = video ? Number(video.height) || 0 : 0;
  // Apply the sample aspect ratio so anamorphic sources report their display size.
  let width = codedWidth;
  const sar = video && video.sample_aspect_ratio;
  if (sar && sar !== "1:1" && sar !== "0:1") {
    const [sn, sd] = sar.split(":").map(Number);
    if (sn > 0 && sd > 0) width = Math.round((codedWidth * sn) / sd / 2) * 2;
  }
  const swap = rotation === 90 || rotation === 270;

  const media = {
    path: filePath,
    kind,
    name: path.basename(filePath),
    duration: kind === "image" ? 0 : Math.round(durationSec * US),
    width: swap ? codedHeight : width,
    height: swap ? width : codedHeight,
    fps: kind === "video" ? rate(video.avg_frame_rate) || rate(video.r_frame_rate) : 0,
    hasAudio: Boolean(audio),
    rotation,
    size: Number(size != null ? size : format.size) || 0,
    // Extra fields (not in the minimal contract) used for proxy decisions and the audio material.
    codedWidth,
    codedHeight,
    videoCodec: video ? video.codec_name || null : null,
    pixFmt: video ? video.pix_fmt || null : null,
    audioCodec: audio ? audio.codec_name || null : null,
    sampleRate: audio ? Number(audio.sample_rate) || 0 : 0,
    channels: audio ? Number(audio.channels) || 0 : 0,
    container: format.format_name || null,
  };
  media.needsProxy = needsProxy(media);
  return media;
}

// Whether Chromium is unlikely to play the file directly (decided by codec name).
function needsProxy(media, platform = process.platform) {
  if (!media || media.kind !== "video") return false;
  const codec = media.videoCodec;
  if (!PLAYABLE_VIDEO.has(codec)) return true;
  if (codec === "hevc" && platform === "linux") return true;
  if ((codec === "h264" || codec === "hevc") && media.pixFmt && !PLAYABLE_PIX.has(media.pixFmt)) return true;
  if (media.container && !PLAYABLE_CONTAINERS.test(media.container)) return true;
  if (media.hasAudio && media.audioCodec && !PLAYABLE_AUDIO.has(media.audioCodec)) return true;
  return false;
}

async function probeJson(filePath) {
  const { stdout } = await run(ffprobePath, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath]);
  return JSON.parse(stdout.toString() || "{}");
}

async function probeFile(filePath) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error(`Not a file: ${filePath}`);
  let json;
  try {
    json = await probeJson(filePath);
  } catch (e) {
    throw new Error(`Cannot read ${path.basename(filePath)}: unsupported or damaged file`);
  }
  return parseProbe(json, { path: filePath, size: stat.size });
}

module.exports = { parseProbe, needsProxy, streamRotation, rate, probeJson, probeFile, US };
