import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, mainTrack, findSegment, segmentEnd, projectDuration, normalizeProject, US, MAX_VIDEO_TRACKS } from "../src/engine/project.js";
import * as ops from "../src/engine/ops.js";
import { resolveFrame, sourceTimeAt, curveAverage, retime, audioTimeline, upcomingSegments } from "../src/engine/resolve.js";
import { applyLinkage } from "../src/engine/linkage.js";
import { BASIC_EASES, EASE_PRESETS, moveKeys, setEaseAt, removeKeysAt, shiftKeys, scaleKeys, keyTimes } from "../src/engine/keyframes.js";

function setup() {
  let project = createProject();
  const a = createMaterial("video", { name: "a", path: "/a.mp4", duration: 10 * US, width: 1920, height: 1080, hasAudio: true });
  const b = createMaterial("video", { name: "b", path: "/b.mp4", duration: 6 * US, width: 1920, height: 1080, hasAudio: true });
  const t = createMaterial("text", { name: "Title", text: "Title" });
  const m = createMaterial("audio", { name: "music", path: "/m.mp3", duration: 30 * US });
  for (const material of [a, b, t, m]) project = ops.addMaterial(project, material);
  return { project, a, b, t, m };
}

function two() {
  const base = setup();
  const first = ops.addClip(base.project, base.a.id);
  const second = ops.addClip(first.project, base.b.id);
  return { ...base, project: second.project, one: first.segmentId, two: second.segmentId };
}

const seg = (project, id) => findSegment(project, id).segment;
const starts = (project) => mainTrack(project).segments.map((s) => s.start);
const audioTracks = (project) => project.tracks.filter((t) => t.kind === "audio");

test("magnet off keeps gaps and positions", () => {
  let { project, one, two: second } = two();
  project = ops.setMainMagnet(project, false);
  project = ops.moveSegment(project, second, { start: 14 * US });
  assert.deepEqual(starts(project), [0, 14 * US]);
  project = ops.deleteSegments(project, [one]);
  assert.deepEqual(starts(project), [14 * US]);
  assert.equal(projectDuration(project), 20 * US);
  project = ops.setMainMagnet(project, true);
  assert.deepEqual(starts(project), [0]);
});

test("magnet off: trimming stops at the neighbours and never ripples", () => {
  let { project, one, two: second } = two();
  project = ops.setMainMagnet(project, false);
  project = ops.moveSegment(project, second, { start: 12 * US });
  project = ops.trimSegment(project, second, "left", 11 * US);
  assert.equal(seg(project, second).start, 12 * US, "no source before the start of the file");
  project = ops.trimSegment(project, one, "right", 4 * US);
  assert.deepEqual(starts(project), [0, 12 * US]);
  project = ops.trimSegment(project, one, "right", 20 * US);
  assert.equal(seg(project, one).duration, 10 * US, "limited by the source");
  project = ops.trimSegment(project, second, "left", 13 * US);
  assert.equal(seg(project, second).start, 13 * US);
  assert.equal(seg(project, second).sourceStart, 1 * US);
});

test("magnet off: a new clip that would overlap goes to an overlay track", () => {
  let { project, a, b } = setup();
  project = ops.setMainMagnet(project, false);
  ({ project } = ops.addClip(project, a.id, { at: 2 * US }));
  assert.deepEqual(starts(project), [2 * US]);
  const added = ops.addClip(project, b.id, { at: 3 * US });
  assert.equal(findSegment(added.project, added.segmentId).track.main, false);
});

test("left trim shifts keyframes and can extend a still leftwards", () => {
  let { project } = setup();
  const picture = createMaterial("image", { path: "/p.png", width: 100, height: 100 });
  project = ops.addMaterial(project, picture);
  project = ops.setMainMagnet(project, false);
  const added = ops.addClip(project, picture.id, { at: 4 * US, duration: 2 * US });
  project = ops.updateSegment(added.project, added.segmentId, { keyframes: { opacity: [{ t: US, v: 1 }] } });
  project = ops.trimSegment(project, added.segmentId, "left", 2 * US);
  const s = seg(project, added.segmentId);
  assert.equal(s.start, 2 * US);
  assert.equal(s.duration, 4 * US);
  assert.equal(s.keyframes.opacity[0].t, 3 * US);
});

test("split and freeze keep the right source on reversed clips", () => {
  let { project, a } = setup();
  const added = ops.addClip(project, a.id);
  project = ops.updateSegment(added.project, added.segmentId, { reverse: true });
  project = ops.splitAt(project, 4 * US);
  const [first, second] = mainTrack(project).segments;
  assert.equal(first.sourceStart, 6 * US, "the first half plays the end of the file");
  assert.equal(second.sourceStart, 0);
  assert.ok(Math.abs(sourceTimeAt(second, 4 * US) - (6 * US - 1)) <= 1);
});

test("split on a curve keeps the source continuous and the total length", () => {
  let { project, a } = setup();
  const added = ops.addClip(project, a.id);
  const curve = [{ t: 0, v: 0.5 }, { t: 0.5, v: 4 }, { t: 1, v: 0.5 }];
  project = ops.setSpeedCurve(added.project, added.segmentId, curve);
  const whole = seg(project, added.segmentId);
  assert.ok(Math.abs(whole.speed - curveAverage(curve)) < 1e-9);
  assert.equal(whole.duration, Math.round((10 * US) / curveAverage(curve)));
  const at = Math.round(whole.duration * 0.3);
  const expected = sourceTimeAt(whole, at);
  project = ops.splitAt(project, at);
  const [first, second] = mainTrack(project).segments;
  assert.ok(Math.abs(second.sourceStart - expected) <= 2, `${second.sourceStart} vs ${expected}`);
  assert.ok(Math.abs(sourceTimeAt(first, segmentEnd(first)) - expected) < 2000);
  assert.ok(Math.abs(sourceTimeAt(second, segmentEnd(second)) - 10 * US) < 2000);
  assert.equal(projectDuration(project), whole.duration);
});

test("retime slices reversed and frozen clips", () => {
  assert.deepEqual(retime({ sourceStart: US, duration: 4 * US, speed: 2 }, US, 3 * US), { duration: 2 * US, sourceStart: 3 * US, speed: 2, speedCurve: null });
  assert.equal(retime({ sourceStart: 0, duration: 4 * US, speed: 1, reverse: true }, 0, US).sourceStart, 3 * US);
  assert.equal(retime({ sourceStart: 5, duration: US, speed: 1, freeze: true }, 0, 3 * US).sourceStart, 5);
});

test("speed curve can be removed and is refused when too short", () => {
  let { project, a } = setup();
  const added = ops.addClip(project, a.id, { duration: US / 2 });
  const fast = [{ t: 0, v: 10 }, { t: 1, v: 10 }];
  assert.equal(ops.setSpeedCurve(added.project, added.segmentId, fast), added.project);
  const slow = ops.setSpeedCurve(added.project, added.segmentId, [{ t: 0, v: 0.5 }, { t: 1, v: 0.5 }]);
  assert.equal(seg(slow, added.segmentId).duration, US);
  const back = seg(ops.setSpeedCurve(slow, added.segmentId, null), added.segmentId);
  assert.equal(back.speedCurve, null);
  assert.equal(back.duration, US / 2);
  assert.equal(seg(ops.setSpeed(slow, added.segmentId, 2), added.segmentId).speedCurve, null);
});

test("freeze inserts a 3 s still, also at the start of a clip", () => {
  let { project, one } = two();
  const frozen = ops.freezeFrame(project, one, 4 * US);
  const main = mainTrack(frozen).segments;
  assert.equal(main[1].freeze, true);
  assert.equal(main[1].duration, ops.FREEZE_DURATION);
  assert.equal(main[1].sourceStart, 4 * US);
  assert.equal(projectDuration(frozen), 19 * US);
  const atStart = mainTrack(ops.freezeFrame(project, one, 0)).segments;
  assert.equal(atStart[0].freeze, true);
  assert.equal(atStart[1].id, one);
});

test("delete left and delete right trim the clip under the playhead", () => {
  const { project, one, two: second } = two();
  const left = ops.deleteSide(project, [], 3 * US, "left");
  assert.equal(seg(left.project, one).sourceStart, 3 * US);
  assert.equal(seg(left.project, one).duration, 7 * US);
  assert.equal(left.time, 0, "the playhead moves to the clip's new start");
  const right = ops.deleteSide(project, [second], 12 * US, "right");
  assert.equal(seg(right.project, second).duration, 2 * US);
  assert.equal(right.time, 12 * US);
});

test("split targets the selection, else the main clip", () => {
  let { project, t, one } = two();
  const title = ops.addClip(project, t.id, { at: US, duration: 5 * US });
  assert.deepEqual(ops.splitTargets(title.project, 2 * US, []), [one]);
  assert.deepEqual(ops.splitTargets(title.project, 2 * US, [title.segmentId]), [title.segmentId]);
});

test("groups select, move and duplicate together", () => {
  let { project, t } = setup();
  const x = ops.addClip(project, t.id, { at: 0, duration: US });
  const y = ops.addClip(x.project, t.id, { at: 3 * US, duration: US });
  project = ops.groupSegments(y.project, [x.segmentId, y.segmentId]);
  assert.equal(ops.expandSelection(project, [x.segmentId]).length, 2);
  project = ops.moveSegments(project, ops.expandSelection(project, [x.segmentId]), { primaryId: x.segmentId, delta: 2 * US });
  assert.equal(seg(project, x.segmentId).start, 2 * US);
  assert.equal(seg(project, y.segmentId).start, 5 * US);
  const dup = ops.duplicateSegments(project, [x.segmentId, y.segmentId]);
  assert.equal(dup.ids.length, 2);
  assert.notEqual(seg(dup.project, dup.ids[0]).groupId, seg(project, x.segmentId).groupId);
  assert.equal(seg(dup.project, dup.ids[0]).groupId, seg(dup.project, dup.ids[1]).groupId);
  project = ops.ungroupSegments(project, [x.segmentId]);
  assert.equal(seg(project, y.segmentId).groupId, undefined);
});

test("separated audio follows its video until it is restored or unlinked", () => {
  let { project, one, two: second } = two();
  project = ops.detachAudio(project, second);
  assert.equal(audioTracks(project).length, 1);
  const sound = audioTracks(project)[0].segments[0];
  assert.equal(sound.start, 10 * US);
  assert.equal(sound.linkId, seg(project, second).linkId);
  assert.equal(seg(project, second).volume, 0);
  assert.equal(ops.canDetachAudio(project, second), false);
  // Ripple: removing the first clip moves picture and sound together.
  const rippled = ops.deleteSegments(project, [one]);
  assert.equal(audioTracks(rippled)[0].segments[0].start, 0);
  // Split, speed and delete act on both.
  const split = ops.splitAt(project, 12 * US, [second]);
  assert.equal(audioTracks(split)[0].segments.length, 2);
  const [, tail] = audioTracks(split)[0].segments;
  assert.equal(tail.linkId, mainTrack(split).segments[2].linkId);
  assert.notEqual(tail.linkId, sound.linkId);
  const faster = ops.setSpeed(project, second, 2);
  assert.equal(audioTracks(faster)[0].segments[0].duration, 3 * US);
  assert.equal(audioTracks(ops.deleteSegments(project, [second])).length, 0);
  const restored = ops.restoreAudio(project, second);
  assert.equal(audioTracks(restored).length, 0);
  assert.equal(seg(restored, second).volume, 1);
  assert.equal(seg(restored, second).linkId, undefined);
  const free = ops.unlinkSegments(project, [second]);
  assert.equal(audioTracks(ops.deleteSegments(free, [second])).length, 1);
  assert.equal(ops.canLink(free, [second, sound.id]), true);
  const relinked = ops.linkSegments(free, [second, sound.id]);
  assert.ok(seg(relinked, sound.id).linkId);
  assert.equal(seg(relinked, sound.id).linkId, seg(relinked, second).linkId);
});

test("colour labels and hide clip", () => {
  let { project, one, two: second } = two();
  project = ops.setClipColor(project, [one], "#ff0000");
  assert.equal(seg(project, one).color, "#ff0000");
  assert.equal(seg(ops.setClipColor(project, [one], null), one).color, undefined);
  project = ops.toggleDisabled(project, [one]);
  assert.equal(seg(project, one).disabled, true);
  assert.equal(resolveFrame(project, US).layers.length, 0);
  assert.equal(resolveFrame(project, US).audio.length, 0);
  assert.ok(upcomingSegments(project, 0, 20 * US).every((item) => item.segment.id !== one));
  assert.equal(audioTimeline(project).tracks.flatMap((t) => t.segments).length, 1);
  project = ops.toggleDisabled(project, [one, second]);
  assert.equal(seg(project, second).disabled, true, "a mixed selection hides everything");
  project = ops.toggleDisabled(project, [one, second]);
  assert.equal(seg(project, one).disabled, undefined);
});

test("replace keeps timing and effects", () => {
  let { project, a, b, t, one, two: second } = two();
  project = ops.updateSegment(project, one, { opacity: 0.5, duration: 4 * US });
  const swapped = seg(ops.replaceClip(project, one, b.id, { sourceStart: US }), one);
  assert.equal(swapped.materialId, b.id);
  assert.equal(swapped.duration, 4 * US);
  assert.equal(swapped.sourceStart, US);
  assert.equal(swapped.opacity, 0.5);
  const short = ops.replaceClip(ops.updateSegment(project, one, { duration: 8 * US }), one, b.id);
  assert.equal(seg(short, one).duration, 6 * US);
  assert.equal(seg(short, second).start, 6 * US);
  assert.equal(ops.replaceClip(project, one, t.id), project, "text cannot replace video");
});

test("keyframes can be retimed, eased and removed", () => {
  let { project, one } = two();
  project = ops.updateSegment(project, one, { keyframes: { opacity: [{ t: US, v: 0 }, { t: 3 * US, v: 1 }], "transform.x": [{ t: US, v: 5 }] } });
  assert.deepEqual(keyTimes(seg(project, one).keyframes), [US, 3 * US]);
  project = ops.moveKeyframes(project, one, null, US, 2 * US);
  assert.deepEqual(keyTimes(seg(project, one).keyframes), [2 * US, 3 * US]);
  project = ops.moveKeyframes(project, one, ["opacity"], 3 * US, 90 * US);
  assert.equal(seg(project, one).keyframes.opacity[1].t, 10 * US);
  project = ops.setKeyframeEase(project, one, ["opacity"], 2 * US, "easeInOut");
  assert.equal(seg(project, one).keyframes.opacity[0].ease, "easeInOut");
  assert.equal(seg(project, one).keyframes["transform.x"][0].ease, undefined);
  project = ops.removeKeyframes(project, one, null, 2 * US);
  assert.deepEqual(Object.values(seg(project, one).keyframes).flat().length, 1);
});

test("keyframe list helpers", () => {
  const keys = { opacity: [{ t: 0, v: 0 }, { t: US, v: 1 }] };
  assert.equal(BASIC_EASES.map((e) => e.name).join(), "Ease in,Ease out,Easing,Linear");
  assert.ok(EASE_PRESETS.length >= 8);
  assert.deepEqual(shiftKeys(keys, 5).opacity.map((k) => k.t), [5, US + 5]);
  assert.deepEqual(scaleKeys(keys, 2).opacity.map((k) => k.t), [0, 2 * US]);
  assert.equal(moveKeys(keys, null, US, 0).opacity.length, 1, "a key dropped on another replaces it");
  assert.equal(setEaseAt(keys, null, 0, "easeIn").opacity[0].ease, "easeIn");
  assert.equal(removeKeysAt(keys, null, 0).opacity.length, 1);
});

test("compound clips render, open, edit, close and break apart", () => {
  let { project, t, one, two: second } = two();
  const title = ops.addClip(project, t.id, { at: US, duration: 2 * US });
  const made = ops.createCompound(title.project, [one, second, title.segmentId]);
  project = made.project;
  const compound = project.materials[seg(project, made.segmentId).materialId];
  assert.equal(compound.kind, "compound");
  assert.equal(compound.name, "Compound clip1");
  assert.equal(compound.duration, 16 * US);
  assert.equal(mainTrack(project).segments.length, 1);
  assert.equal(project.tracks.length, 1);
  assert.equal(ops.isCompoundSegment(project, made.segmentId), true);

  const frame = resolveFrame(project, 2 * US);
  assert.equal(frame.layers.length, 2, "video and title come through");
  assert.equal(frame.audio.length, 1);
  assert.equal(frame.audio[0].sourceTime, 2 * US);
  assert.ok(frame.layers.every((l) => l.segment.id.startsWith(`${made.segmentId}/`)));
  assert.ok(audioTimeline(project).tracks.flatMap((x) => x.segments).length >= 2);

  // Moving the compound moves what it shows.
  const shifted = ops.setMainMagnet(project, false);
  const moved = ops.moveSegment(shifted, made.segmentId, { start: 5 * US });
  assert.equal(resolveFrame(moved, 7 * US).audio[0].sourceTime, 2 * US);

  let inside = ops.openCompound(project, made.segmentId);
  assert.deepEqual(ops.compoundPath(inside), ["Compound clip1"]);
  assert.equal(mainTrack(inside).segments.length, 2);
  assert.equal(ops.rootProject(inside).tracks.length, 1);
  inside = ops.deleteSegments(inside, [second]);
  const closed = ops.closeCompound(inside);
  assert.deepEqual(ops.compoundPath(closed), []);
  assert.equal(closed.materials[compound.id].duration, 10 * US);
  assert.equal(seg(closed, made.segmentId).duration, 10 * US);
  assert.equal(projectDuration(closed), 10 * US);
  assert.equal(ops.rootProject(inside).materials[compound.id].duration, 10 * US);

  const broken = ops.breakCompound(project, made.segmentId);
  assert.equal(broken.ids.length, 3);
  assert.equal(projectDuration(broken.project), 16 * US);
  assert.equal(mainTrack(broken.project).segments.length, 2);
  assert.ok(broken.ids.every((id) => findSegment(broken.project, id)));
});

test("compound materials survive a save and reload", () => {
  const { project, one } = two();
  const made = ops.createCompound(project, [one]);
  const loaded = normalizeProject(JSON.parse(JSON.stringify(made.project)));
  assert.equal(resolveFrame(loaded, US).layers.length, 1);
});

test("markers carry name, colour and note", () => {
  let project = createProject();
  project = ops.addMarker(project, 5 * US, "Beat", ops.MARKER_COLORS[2], "cut here");
  project = ops.addMarker(project, US);
  assert.deepEqual(project.markers.map((m) => m.time), [US, 5 * US]);
  const marker = project.markers[1];
  assert.equal(marker.note, "cut here");
  project = ops.updateMarker(project, marker.id, { time: 0, label: "Start" });
  assert.equal(project.markers[0].label, "Start");
  assert.ok(ops.snapPoints(project).includes(US));
  assert.equal(ops.removeMarker(project, marker.id).markers.length, 1);
  assert.equal(ops.clearMarkers(project).markers.length, 0);
});

test("export range and cut points", () => {
  const { project, two: second } = two();
  assert.deepEqual(ops.cutPoints(project), [0, 10 * US, 16 * US]);
  assert.deepEqual(ops.rangeOfSegments(project, [second]), { start: 10 * US, end: 16 * US });
  assert.deepEqual(ops.exportRange(project, null), { start: 0, end: 16 * US });
  assert.deepEqual(ops.exportRange(project, { start: 2 * US }), { start: 2 * US, end: 16 * US });
  assert.deepEqual(ops.exportRange(project, { end: 4 * US }), { start: 0, end: 4 * US });
  assert.deepEqual(ops.exportRange(project, { start: 20 * US, end: 30 * US }), { start: 0, end: 16 * US });
});

test("mute all, hide all and track height", () => {
  let { project } = two();
  project = ops.setAllTracks(project, { muted: true, hidden: true });
  assert.ok(project.tracks.every((t) => t.muted && t.hidden));
  project = ops.setTrack(project, mainTrack(project).id, { height: "tall" });
  assert.equal(mainTrack(project).height, "tall");
});

test("the project holds at most 40 video tracks", () => {
  let { project, a } = setup();
  ({ project } = ops.addClip(project, a.id));
  for (let i = 1; i < MAX_VIDEO_TRACKS; i += 1) ({ project } = ops.addClip(project, a.id, { at: 0, overlay: true }));
  assert.equal(ops.videoTrackCount(project), 40);
  assert.throws(() => ops.addClip(project, a.id, { at: 0, overlay: true }), /40 video tracks/);
});

test("linkage moves and deletes attached items with their clip", () => {
  let { project, t, one, two: second } = two();
  const title = ops.addClip(project, t.id, { at: 12 * US, duration: US });
  const before = title.project;
  const moved = applyLinkage(before, ops.deleteSegments(before, [one]));
  assert.equal(seg(moved, title.segmentId).start, 2 * US);
  const gone = applyLinkage(before, ops.deleteSegments(before, [second]));
  assert.equal(findSegment(gone, title.segmentId), null);
  const off = { ...before, linkKinds: [] };
  assert.ok(findSegment(applyLinkage(off, ops.deleteSegments(off, [second])), title.segmentId));
});
