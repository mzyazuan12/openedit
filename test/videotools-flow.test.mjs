// The clip edits behind the video and audio tool panels, run against the real
// store with a stand-in for the desktop bridge.
import test from "node:test";
import assert from "node:assert/strict";

const US = 1_000_000;
const calls = [];
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = {
  openedit: {
    media: { fileUrl: (p) => `file://${p}`, async thumbnails() { return []; }, async waveform() { return null; } },
    project: { async save() {}, async list() { return []; } },
    videoTools: {
      onProgress: () => () => {},
      cancel: () => {},
      async process(options) {
        calls.push(options);
        return { path: `/processed/${calls.length}.mp4`, duration: options.durationUs, width: 1920, height: 1080, fps: 30, hasAudio: true };
      },
    },
    audio: { async extract() { return { path: "/extracted.wav", duration: 10 * US }; } },
    ai: {
      onProgress: () => () => {},
      async processAudio({ task, duration }) { return { path: `/ai/${task}.wav`, duration: duration || 10 * US }; },
      async beats() { return { beats: [US, 3 * US, 9 * US], bpm: 60 }; },
    },
  },
};

const { useEditor } = await import("../src/renderer/store.js");
const { createProject, createMaterial, findSegment } = await import("../src/engine/project.js");
const ops = await import("../src/engine/ops.js");
const video = await import("../src/renderer/videotools/apply.js");
const audio = await import("../src/renderer/audio/actions.js");

function setup(fields = {}) {
  const material = createMaterial("video", { path: "/clip.mp4", duration: 10 * US, width: 1920, height: 1080, fps: 30, hasAudio: true });
  let project = ops.addMaterial(createProject(), material);
  const added = ops.addClip(project, material.id, { duration: 3 * US, fields: { sourceStart: 2 * US, ...fields } });
  useEditor.getState().replace(added.project);
  calls.length = 0;
  return { material, id: added.segmentId };
}
const segment = (id) => findSegment(useEditor.getState().project, id)?.segment;
const material = (id) => useEditor.getState().project.materials[segment(id).materialId];
test.after(() => setTimeout(() => process.exit(0), 50));

test("reverse swaps in a rendered file and switching it off restores the range", async () => {
  const { material: original, id } = setup();
  await video.toggleReverse(id);
  assert.deepEqual(calls[0].steps, [{ type: "reverse" }]);
  assert.equal(calls[0].startUs, 2 * US);
  assert.equal(calls[0].durationUs, 3 * US);
  assert.equal(material(id).path, "/processed/1.mp4");
  assert.equal(segment(id).sourceStart, 0);
  assert.equal(segment(id).reverse, false);
  await video.toggleReverse(id);
  assert.equal(segment(id).materialId, original.id);
  assert.equal(segment(id).sourceStart, 2 * US);
  assert.equal(segment(id).processing, null);
  assert.equal(segment(id).original, null);
});

test("a split half of a reversed clip maps back to the matching source range", async () => {
  const { id } = setup();
  await video.toggleReverse(id);
  const state = useEditor.getState();
  state.commit(ops.splitAt(state.project, US, [id]));
  const second = useEditor.getState().project.tracks.find((t) => t.main).segments[1];
  // The second half of the reversed clip shows source 2 s .. 4 s.
  assert.equal(video.originalOf(useEditor.getState().project, second).sourceStart, 2 * US);
  const first = segment(id);
  assert.equal(video.originalOf(useEditor.getState().project, first).sourceStart, 4 * US);
});

test("steps combine in order and always start from the original file", async () => {
  const { material: original, id } = setup({ speed: 0.5 });
  await video.setProcessing(id, { stabilize: 3 });
  await video.setProcessing(id, { denoise: "strong" });
  await video.setProcessing(id, { smooth: "flow" });
  const last = calls.at(-1);
  assert.equal(last.input, "/clip.mp4");
  assert.equal(last.startUs, 2 * US);
  assert.equal(last.durationUs, 1.5 * US);
  assert.deepEqual(last.steps.map((s) => s.type), ["denoise", "stabilize", "slowmo"]);
  assert.equal(segment(id).stabilize, 3);
  assert.equal(material(id).processedFrom, original.id);
  await video.setProcessing(id, { stabilize: null, denoise: null, smooth: null });
  assert.equal(segment(id).materialId, original.id);
  assert.equal(segment(id).sourceStart, 2 * US);
  assert.equal(segment(id).stabilize, 0);
});

test("noise reduction and voice isolation set a processed soundtrack", async () => {
  const { id } = setup();
  await audio.setAudioProcess(id, { denoise: true });
  assert.equal(segment(id).audioOverride.path, "/ai/denoise.wav");
  assert.equal(segment(id).audioOverride.from, 0);
  await audio.setAudioProcess(id, { isolate: "vocals" });
  assert.equal(segment(id).audioOverride.task, "vocals+denoise");
  await audio.setAudioProcess(id, { denoise: false, isolate: null });
  assert.equal(segment(id).audioOverride, null);
});

test("separating adds stem clips and can be undone; extract and recover", async () => {
  const { id } = setup();
  await audio.separateStems(id, ["vocals"], true);
  const tracks = () => useEditor.getState().project.tracks.filter((t) => t.kind === "audio").flatMap((t) => t.segments);
  assert.equal(tracks().length, 2);
  assert.equal(segment(id).audioDetached, true);
  audio.resetSeparation(id);
  assert.equal(tracks().length, 0);
  assert.equal(segment(id).audioDetached, false);

  await audio.extractAudio(id);
  assert.equal(tracks().length, 1);
  assert.equal(tracks()[0].sourceStart, 2 * US);
  assert.equal(tracks()[0].duration, 3 * US);
  assert.equal(segment(id).audioDetached, true);
  audio.recoverAudio(id);
  assert.equal(segment(id).audioDetached, false);
});

test("auto beat marks are stored in clip time", async () => {
  const { id } = setup();
  await audio.autoBeats(id, 1);
  // Source 2 s .. 5 s: only the beat at 3 s falls inside.
  assert.deepEqual(segment(id).beats, [US]);
});
