import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, mainTrack, findSegment, US, projectDuration, normalizeProject, formatTimecode } from "../src/engine/project.js";
import { addMaterial, addClip, splitAt, deleteSegments, trimSegment, moveSegment, setSpeed, freezeFrame, duplicateSegment, updateSegment, snap, snapPoints } from "../src/engine/ops.js";

function setup() {
  let project = createProject();
  const a = createMaterial("video", { path: "/a.mp4", duration: 10 * US, width: 1920, height: 1080 });
  const b = createMaterial("video", { path: "/b.mp4", duration: 6 * US, width: 1920, height: 1080 });
  const t = createMaterial("text", { name: "Title" });
  project = addMaterial(addMaterial(addMaterial(project, a), b), t);
  return { project, a, b, t };
}

test("main track packs clips end to end", () => {
  const { project: p0, a, b } = setup();
  let { project } = addClip(p0, a.id);
  ({ project } = addClip(project, b.id));
  const main = mainTrack(project);
  assert.deepEqual(main.segments.map((s) => [s.start, s.duration]), [[0, 10 * US], [10 * US, 6 * US]]);
  assert.equal(projectDuration(project), 16 * US);
  // Dropping b at 1 s puts it first.
  ({ project } = addClip(project, b.id, { at: 1 * US }));
  assert.equal(mainTrack(project).segments[0].materialId, b.id);
  assert.equal(projectDuration(project), 22 * US);
});

test("split, ripple delete and keyframes", () => {
  const { project: p0, a } = setup();
  let { project, segmentId } = addClip(p0, a.id);
  project = updateSegment(project, segmentId, { keyframes: { opacity: [{ t: 1 * US, v: 0 }, { t: 8 * US, v: 1 }] } });
  project = splitAt(project, 4 * US);
  const main = mainTrack(project);
  assert.equal(main.segments.length, 2);
  const [first, second] = main.segments;
  assert.equal(first.duration, 4 * US);
  assert.equal(second.start, 4 * US);
  assert.equal(second.sourceStart, 4 * US);
  assert.deepEqual(first.keyframes.opacity.map((k) => k.t), [1 * US]);
  assert.deepEqual(second.keyframes.opacity.map((k) => k.t), [4 * US]);
  project = deleteSegments(project, [first.id]);
  assert.equal(mainTrack(project).segments[0].start, 0);
  assert.equal(mainTrack(project).segments[0].sourceStart, 4 * US);
});

test("trim respects source length and ripples", () => {
  const { project: p0, a, b } = setup();
  let { project, segmentId } = addClip(p0, a.id);
  ({ project } = addClip(project, b.id));
  project = trimSegment(project, segmentId, "right", 20 * US);
  assert.equal(findSegment(project, segmentId).segment.duration, 10 * US, "cannot pass the source end");
  project = trimSegment(project, segmentId, "left", 3 * US);
  const trimmed = findSegment(project, segmentId).segment;
  assert.equal(trimmed.start, 0);
  assert.equal(trimmed.duration, 7 * US);
  assert.equal(trimmed.sourceStart, 3 * US);
  assert.equal(mainTrack(project).segments[1].start, 7 * US);
});

test("overlays and text find free tracks and empty tracks go away", () => {
  const { project: p0, a, t } = setup();
  let { project } = addClip(p0, a.id);
  let r1 = addClip(project, t.id, { at: 0, duration: 3 * US });
  let r2 = addClip(r1.project, t.id, { at: 1 * US, duration: 3 * US });
  project = r2.project;
  const textTracks = project.tracks.filter((tr) => tr.kind === "text");
  assert.equal(textTracks.length, 2, "overlapping titles go on two tracks");
  assert.ok(project.tracks.indexOf(textTracks[0]) < project.tracks.findIndex((tr) => tr.main), "text sits above video");
  project = moveSegment(project, r2.segmentId, { start: 5 * US, trackId: findSegment(project, r1.segmentId).track.id });
  assert.equal(project.tracks.filter((tr) => tr.kind === "text").length, 1);
});

test("speed changes length; freeze inserts a still", () => {
  const { project: p0, a } = setup();
  let { project, segmentId } = addClip(p0, a.id);
  project = setSpeed(project, segmentId, 2);
  assert.equal(findSegment(project, segmentId).segment.duration, 5 * US);
  project = freezeFrame(project, segmentId, 2 * US, 3 * US);
  const segs = mainTrack(project).segments;
  assert.equal(segs.length, 3);
  assert.equal(segs[1].freeze, true);
  assert.equal(segs[1].sourceStart, 4 * US);
  assert.equal(projectDuration(project), 8 * US);
});

test("transitions overlap neighbours; duplicate; snapping; load", () => {
  const { project: p0, a, b } = setup();
  let { project, segmentId } = addClip(p0, a.id);
  ({ project } = addClip(project, b.id));
  project = updateSegment(project, segmentId, { transition: { id: "fade", duration: 1 * US } });
  assert.equal(mainTrack(project).segments[1].start, 9 * US);
  const dup = duplicateSegment(project, segmentId);
  assert.equal(mainTrack(dup.project).segments.length, 3);
  const points = snapPoints(project, { playhead: 2_500_000 });
  assert.equal(snap(2_430_000, points, 100_000), 2_500_000);
  assert.equal(snap(2_000_000, points, 100_000), 2_000_000);
  const loaded = normalizeProject(JSON.parse(JSON.stringify(project)));
  assert.equal(loaded.tracks.length, project.tracks.length);
  assert.equal(formatTimecode(61 * US + US / 2, 30), "00:01:01:15");
});
