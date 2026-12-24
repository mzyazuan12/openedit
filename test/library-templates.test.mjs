import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, findSegment, mainTrack, projectDuration, US } from "../src/engine/project.js";
import * as ops from "../src/engine/ops.js";
import { applyTemplate, cutRange, isTemplate, makeTemplate } from "../src/engine/templates/index.js";

function build() {
  let project = createProject({ name: "Trip" });
  const put = (kind, fields, options) => {
    const material = createMaterial(kind, fields);
    const result = ops.addClip(ops.addMaterial(project, material), material.id, options);
    project = result.project;
    return result.segmentId;
  };
  const video = put("video", { path: "/m/a.mp4", name: "a.mp4", duration: 4 * US, width: 1920, height: 1080, imported: true }, {});
  const photo = put("image", { path: "/m/b.jpg", name: "b.jpg", width: 800, height: 600, imported: true }, { duration: 2 * US });
  const card = put("image", { url: "data:image/png;base64,AA", path: "data:image/png;base64,AA", generated: "lib:x", width: 16, height: 9 }, { duration: US });
  const title = put("text", { text: "Hello", style: {} }, { at: 0, duration: 2 * US });
  const lower = put("text", { template: { id: "name-bar" }, name: "Name bar" }, { at: 3 * US, duration: 2 * US });
  const music = put("audio", { path: "/m/song.mp3", duration: 30 * US, imported: true }, { at: 0, duration: 7 * US });
  return { project, video, photo, card, title, lower, music };
}

const fill = (kind, path, duration) => ({ kind, path, name: path, width: 100, height: 100, ...(duration ? { duration } : {}) });

test("a template opens slots for imported pictures only", () => {
  const { project, video, photo, card, title } = build();
  const template = makeTemplate(project, { name: "  Holiday " });
  assert.ok(isTemplate(template));
  assert.equal(template.name, "Holiday");
  assert.deepEqual(template.slots.map((s) => s.segmentId), [video, photo]);
  assert.equal(findSegment(template.project, card).segment.materialId, findSegment(project, card).segment.materialId);
  assert.ok(!JSON.stringify(template).includes("/m/a.mp4"), "slot media is not kept");
  assert.ok(JSON.stringify(template).includes("/m/song.mp3"), "music is");
  assert.deepEqual(template.texts.map((t) => t.value), ["Hello", "Alex Morgan", "Product designer"]);
  assert.equal(template.texts[0].key, title);
});

test("applying a template fills slots and edits texts", () => {
  const { project, video, photo, title, lower } = build();
  const template = makeTemplate(project, {});
  const [first, second] = template.slots;
  const lowerMaterial = findSegment(template.project, lower).segment.materialId;
  const made = applyTemplate(template, {
    fills: { [first.id]: { ...fill("video", "/n/long.mp4", 20 * US), sourceStart: 19 * US }, [second.id]: fill("video", "/n/short.mp4", US) },
    texts: { [title]: "Bonjour", [`${lowerMaterial}:name`]: "Sam" },
    name: "Mine",
  });
  assert.equal(made.name, "Mine");
  assert.notEqual(made.id, project.id);
  const a = findSegment(made, video).segment;
  assert.equal(a.duration, 4 * US);
  assert.equal(a.sourceStart, 16 * US, "start is clamped so the clip fits");
  const b = findSegment(made, photo).segment;
  assert.equal(b.duration, 2 * US, "the timeline keeps its length");
  assert.equal(b.speed, 0.5, "a short video plays slower");
  assert.equal(made.materials[b.materialId].path, "/n/short.mp4");
  assert.equal(made.materials[findSegment(made, title).segment.materialId].text, "Bonjour");
  assert.equal(made.materials[lowerMaterial].template.fields.name, "Sam");
  assert.ok(!Object.values(made.materials).some((m) => m.placeholder));
  assert.equal(mainTrack(made).segments.length, 3);
});

test("empty slots need a placeholder", () => {
  const template = makeTemplate(build().project, {});
  assert.throws(() => applyTemplate(template, {}), /Clip 1 has no media/);
  const made = applyTemplate(template, { placeholder: (s) => fill("image", `data:${s.id}`) });
  assert.equal(projectDuration(made), 7 * US);
  assert.throws(() => applyTemplate(template, { placeholder: () => fill("audio", "/a.mp3") }), /video or a photo/);
});

test("fixed clips and ranges", () => {
  const { project, video, photo } = build();
  const template = makeTemplate(project, { slots: [photo] });
  assert.deepEqual(template.slots.map((s) => s.segmentId), [photo]);
  assert.equal(template.project.materials[findSegment(template.project, video).segment.materialId].path, "/m/a.mp4");

  const cut = cutRange(project, { start: US, end: 5 * US });
  assert.equal(projectDuration(cut), 4 * US);
  const clip = findSegment(cut, video).segment;
  assert.deepEqual([clip.start, clip.duration, clip.sourceStart], [0, 3 * US, US]);
  assert.equal(findSegment(cut, photo).segment.start, 3 * US);
  assert.equal(projectDuration(project), 7 * US, "the source project is untouched");
});

test("a range moves keyframes and word timings with the cut", () => {
  let { project, title } = build();
  project = ops.updateSegment(project, title, { keyframes: { opacity: [{ t: 0, v: 0 }, { t: 2 * US, v: 1 }] }, words: [{ start: 0, end: US / 2, text: "He" }, { start: US, end: 2 * US, text: "llo" }] });
  const segment = findSegment(cutRange(project, { start: US, end: 3 * US }), title).segment;
  assert.deepEqual(segment.keyframes.opacity.map((k) => k.t), [-US, US]);
  assert.deepEqual(segment.words.map((w) => [w.start, w.text]), [[0, "llo"]]);
});

test("slots inside compound clips are filled too", () => {
  const { project, video, photo } = build();
  const { project: nested } = ops.createCompound(project, [video, photo]);
  const template = makeTemplate(nested, {});
  assert.equal(template.slots.length, 2);
  const made = applyTemplate(template, { placeholder: (s) => fill("image", `data:${s.id}`) });
  const compound = Object.values(made.materials).find((m) => m.kind === "compound");
  const inner = compound.timeline.tracks.flatMap((t) => t.segments);
  assert.ok(inner.every((s) => made.materials[s.materialId]));
});
