import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, US, mainTrack, findSegment } from "../src/engine/project.js";
import { addMaterial, addClip, deleteSegments, trimSegment } from "../src/engine/ops.js";
import { applyLinkage } from "../src/engine/linkage.js";

test("text over a main clip follows it when an earlier clip is removed or trimmed", () => {
  let p = createProject();
  const a = createMaterial("video", { duration: 4 * US });
  const b = createMaterial("video", { duration: 4 * US });
  const t = createMaterial("text", { text: "Hi" });
  const music = createMaterial("audio", { duration: 20 * US });
  for (const m of [a, b, t, music]) p = addMaterial(p, m);
  let r = addClip(p, a.id); const first = r.segmentId;
  r = addClip(r.project, b.id);
  r = addClip(r.project, t.id, { at: 5 * US, duration: 1 * US }); const title = r.segmentId;
  r = addClip(r.project, music.id, { at: 0 }); const song = r.segmentId;
  const before = r.project;
  let after = applyLinkage(before, deleteSegments(before, [first]));
  assert.equal(findSegment(after, title).segment.start, 1 * US, "title moved with clip b");
  assert.equal(findSegment(after, song).segment.start, 0, "music is not linked");
  after = applyLinkage(before, trimSegment(before, first, "right", 3 * US));
  assert.equal(findSegment(after, title).segment.start, 4 * US);
  assert.equal(mainTrack(after).segments[1].start, 3 * US);
});
