import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createProject, createMaterial, US, projectDuration } from "../src/engine/project.js";
import { addMaterial, addClip, updateSegment } from "../src/engine/ops.js";
import {
  CODECS, bitrateKbps, buildBatchTasks, buildTasks, captionCues, captionText, clipProject, estimateBytes, exportRange,
  fileName, formatClock, formatSize, outputSize, resolutionsFor,
} from "../src/renderer/export-ui/options.js";

const require = createRequire(import.meta.url);
const { normalizeExportOptions } = require("../src/main/export-args.js");

const SETTINGS = {
  video: true, audio: false, gif: false, captions: false, res: 1080, bitrate: "recommended", customKbps: 9000,
  rateControl: "cbr", codec: "h264", format: "mp4", fps: 30, audioFormat: "mp3", gifRes: 320, captionFormat: "srt", addCover: true,
};

function sample() {
  let project = createProject({ name: "Demo", ratio: "16:9", fps: 30 });
  const video = createMaterial("video", { path: "/m/a.mp4", name: "a", duration: 4 * US, width: 1920, height: 1080, hasAudio: true });
  const audio = createMaterial("audio", { path: "/m/b.mp3", name: "b", duration: 3 * US });
  project = addMaterial(addMaterial(project, video), audio);
  const first = addClip(project, video.id);
  const second = addClip(first.project, audio.id);
  return { project: second.project, video: first.segmentId, audio: second.segmentId };
}

function captioned() {
  const { project } = sample();
  const material = { id: "cap", kind: "text", text: "Hello", caption: true };
  const later = { id: "cap2", kind: "text", text: "World", caption: true };
  project.materials.cap = material;
  project.materials.cap2 = later;
  project.tracks.push({ id: "t", kind: "text", segments: [
    { id: "s2", materialId: "cap2", start: 2 * US, duration: 1 * US },
    { id: "s1", materialId: "cap", start: 0.5 * US, duration: 1 * US },
  ] });
  return project;
}

test("output size keeps the ratio with even sides", () => {
  assert.deepEqual(outputSize({ width: 1920, height: 1080 }, 2160), [3840, 2160]);
  assert.deepEqual(outputSize({ width: 1080, height: 1920 }, 720), [720, 1280]);
  assert.deepEqual(outputSize({ width: 1920, height: 1080 }, 480), [854, 480]);
  assert.deepEqual(outputSize({ width: 3840, height: 1634 }, 4320), [8192, 3486]);
});

test("8K is offered for ProRes only", () => {
  assert.ok(!resolutionsFor("h264").some(([, v]) => v === 4320));
  assert.ok(resolutionsFor("prores422").some(([, v]) => v === 4320));
});

test("bit rates come from the published table", () => {
  assert.equal(bitrateKbps("recommended", 1080, 30, "h264"), 12000);
  assert.equal(bitrateKbps("low", 2160, 60, "h264"), 40000);
  assert.equal(bitrateKbps("high", 720, 24, "hevc"), 12000);
  assert.equal(bitrateKbps("recommended", 1080, 25, "av1"), 8800);
  assert.equal(bitrateKbps(5000, 1080, 30), 5000);
});

test("size, clock and file name formatting", () => {
  assert.equal(formatSize(1_500_000_000), "1.5 GB");
  assert.equal(formatSize(2_400_000), "2.4 MB");
  assert.equal(formatClock(3_725 * US), "01:02:05");
  assert.equal(fileName('a/b:c*?"<>|'), "a-b-c------");
  assert.equal(fileName("..."), "Untitled");
  assert.equal(fileName("x".repeat(80)).length, 50);
  const bytes = estimateBytes(SETTINGS, { width: 1920, height: 1080 }, 10);
  assert.equal(bytes, ((12000 + 192) * 1000 * 10) / 8);
  assert.ok(estimateBytes({ ...SETTINGS, codec: "prores422hq" }, { width: 1920, height: 1080 }, 10) > bytes * 10);
});

test("the marked range is exported, clamped to the timeline", () => {
  assert.deepEqual(exportRange(null, 10), { start: 0, end: 10, partial: false });
  assert.deepEqual(exportRange({ start: 2, end: 50 }, 10), { start: 2, end: 10, partial: true });
  assert.deepEqual(exportRange({ start: 8, end: 8 }, 10), { start: 0, end: 10, partial: false });
});

test("every codec choice passes the exporter's own validation", () => {
  const { project } = sample();
  for (const codec of CODECS) {
    for (const format of codec.formats) {
      const [task] = buildTasks({ settings: { ...SETTINGS, codec: codec.id, format }, project, range: { start: 0, end: 2 * US }, folder: "/out", title: "Demo" });
      const options = normalizeExportOptions(task.options);
      assert.equal(options.format, format, codec.label);
      assert.equal(options.codec, codec.codec, codec.label);
      assert.equal(task.options.path, `/out/Demo.${format}`);
      // Planar frames only where the encoder is 4:2:0 and nothing is transparent.
      assert.equal(options.pixels === "i420", ["h264", "hevc", "av1"].includes(codec.codec) && !codec.alpha, codec.label);
    }
  }
});

test("each group writes its own file", () => {
  const project = captioned();
  const range = { start: 0, end: projectDuration(project) };
  const tasks = buildTasks({ settings: { ...SETTINGS, audio: true, audioFormat: "flac", gif: true, captions: true, bitrate: "custom" }, project, range, folder: "/out/", title: "My film" });
  assert.deepEqual(tasks.map((t) => t.kind), ["video", "audio", "gif", "captions"]);
  assert.deepEqual(tasks[0].options.bitrate, { mode: "custom", kbps: 9000, rc: "cbr" });
  assert.equal(tasks[1].options.path, "/out/My film.flac");
  assert.equal(tasks[2].options.fps, 20);
  assert.equal(tasks[2].options.width, 568);
  assert.equal(tasks[3].path, "/out/My film.srt");
  for (const task of tasks.slice(0, 3)) normalizeExportOptions(task.options);
});

test("captions are cut to the range and timed from its start", () => {
  const project = captioned();
  const cues = captionCues(project, { start: 1 * US, end: 2.5 * US });
  assert.deepEqual(cues, [{ start: 0, end: 0.5 * US, text: "Hello" }, { start: 1 * US, end: 1.5 * US, text: "World" }]);
  assert.equal(captionText(cues, "txt"), "Hello\nWorld\n");
  assert.match(captionText(cues, "srt"), /00:00:00,000 --> 00:00:00,500\nHello/);
});

test("export selected clips writes one file per clip", () => {
  const { project, video, audio } = sample();
  const shifted = updateSegment(project, video, { start: 2 * US });
  const clip = clipProject(shifted, video);
  assert.equal(projectDuration(clip.project), 4 * US);
  assert.equal(clip.project.tracks.filter((t) => t.main).length, 1);
  const tasks = buildBatchTasks({ settings: { ...SETTINGS, captions: true }, project: shifted, segmentIds: [video, audio, "missing"], folder: "/out", title: "Cut" });
  assert.deepEqual(tasks.map((t) => [t.kind, t.options.path]), [["video", "/out/Cut_1.mp4"], ["audio", "/out/Cut_2.mp3"]]);
  assert.equal(tasks[0].options.range.end, 4 * US);
});
