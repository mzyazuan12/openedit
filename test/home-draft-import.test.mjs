import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draftToProject, mapRatio, resolveDraftPath } from "../src/engine/draft-import.js";
import { projectDuration, US } from "../src/engine/project.js";

const fixture = () => JSON.parse(readFileSync(new URL("./fixtures/home-synthetic-draft.json", import.meta.url), "utf8"));
const opts = { draftDir: "/drafts/abc", fileUrl: (p) => `oe://${p}`, now: 1234 };

test("canvas, fps, name and times come from the draft", () => {
  const { project } = draftToProject(fixture(), opts);
  assert.equal(project.format, "openedit-project");
  assert.equal(project.name, "Synthetic trip");
  assert.equal(project.fps, 29.97);
  assert.deepEqual([project.canvas.width, project.canvas.height, project.canvas.ratio], [1080, 1920, "9:16"]);
  assert.equal(project.createdAt, 1700000000000);
  assert.equal(project.updatedAt, 1700003600000);
  assert.deepEqual(project.canvas.background, { type: "color", color: "#112233", blur: 0, image: null });
});

test("video segments: timing, source offset, speed, volume, transform", () => {
  const { project } = draftToProject(fixture(), opts);
  const main = project.tracks.find((t) => t.main);
  assert.equal(main.kind, "video");
  const [a, b, c] = main.segments;
  assert.equal(a.sourceStart, 1 * US);
  assert.equal(a.speed, 2);
  assert.equal(a.volume, 0.5);
  assert.equal(a.opacity, 0.8);
  assert.equal(a.transform.x, 0.1);
  assert.equal(a.transform.y, -0.2); // y flips: CapCut up -> Openedit down
  assert.equal(a.transform.scale, 1.5);
  assert.equal(a.transform.rotation, 15);
  assert.equal(a.transform.flipH, true);
  assert.equal(a.transform.flipV, false);
  assert.equal(b.reverse, true);
  assert.equal(b.transform.scale, 1);
  assert.equal(b.transform.scaleY, 0.5); // non-uniform scale keeps per-axis values
  assert.equal(project.materials[c.materialId].kind, "image");
  // transition keeps the next clip overlapping by its duration
  assert.equal(a.transition.id, "blur");
  assert.equal(a.transition.duration, 600000);
  assert.equal(b.start, a.duration - 600000);
});

test("curve speed falls back to the average and warns", () => {
  const { project, warnings } = draftToProject(fixture(), opts);
  const b = project.tracks.find((t) => t.main).segments[1];
  assert.equal(b.speed, 1);
  assert.ok(warnings.some((w) => w.code === "curve-speed"));
  assert.ok(warnings.some((w) => w.code === "transition" && /CloudOnlyFlash/.test(w.message)));
});

test("materials, placeholder paths and media list", () => {
  const { project, mediaPaths, stats } = draftToProject(fixture(), opts);
  const paths = Object.values(project.materials).map((m) => m.path).filter(Boolean);
  assert.ok(paths.includes("/media/clip-a.mp4"));
  assert.ok(paths.includes("/drafts/abc/Resources/clip-b.mov"));
  assert.deepEqual([...mediaPaths].sort(), [...new Set(paths)].sort());
  assert.equal(stats.video, 2);
  assert.equal(stats.image, 1);
  assert.equal(stats.audio, 1);
  assert.equal(stats.text, 1);
  assert.equal(stats.sticker, 1);
  const v1 = Object.values(project.materials).find((m) => m.path === "/media/clip-a.mp4");
  assert.equal(v1.kind, "video");
  assert.equal(v1.duration, 12 * US);
  assert.equal(v1.hasAudio, true);
  assert.equal(Object.values(project.materials).find((m) => m.path?.endsWith("clip-b.mov")).hasAudio, false);
});

test("audio, fades, text style, stickers", () => {
  const { project, warnings } = draftToProject(fixture(), opts);
  const audio = project.tracks.find((t) => t.kind === "audio");
  assert.equal(audio.segments[0].volume, 0.8);
  assert.equal(audio.segments[0].sourceStart, 5 * US);
  assert.equal(audio.segments[0].fadeIn, 500000);
  assert.equal(audio.segments[0].fadeOut, 1000000);
  const text = project.tracks.find((t) => t.kind === "text").segments[0];
  const tm = project.materials[text.materialId];
  assert.equal(tm.text, "Hello\nworld");
  assert.equal(tm.style.color, "#ff0000");
  assert.equal(tm.style.bold, true);
  assert.equal(tm.style.size, 64);
  assert.deepEqual(tm.style.stroke, { color: "#000000", width: 3 });
  assert.equal(text.transform.y, 0.6);
  const stickers = project.tracks.find((t) => t.kind === "sticker");
  assert.equal(stickers.segments.length, 1);
  assert.equal(project.materials[stickers.segments[0].materialId].src, "oe:///media/star.png");
  assert.ok(warnings.some((w) => w.code === "sticker-cloud"));
});

test("track order, hidden clips, markers, skipped effects", () => {
  const { project, warnings, stats } = draftToProject(fixture(), opts);
  const kinds = project.tracks.map((t) => (t.main ? "main" : t.kind));
  assert.deepEqual(kinds, ["sticker", "text", "video", "main", "audio"]);
  assert.equal(project.tracks.filter((t) => t.main).length, 1);
  const pip = project.tracks.find((t) => t.kind === "video" && !t.main);
  assert.equal(pip.segments[0].hidden, true);
  assert.deepEqual(project.markers.map((m) => [m.time, m.label, m.color]), [[2500000, "Beat", "#ff0000"]]);
  assert.ok(warnings.some((w) => w.code === "track-effect"));
  assert.ok(warnings.some((w) => w.code === "effects"));
  assert.equal(stats.markers, 1);
  assert.equal(projectDuration(project), 9 * US); // audio runs longest; main track ends at 8.4 s after the overlap
});

test("original ratio with 0x0 canvas follows the first clip; no tracks gives an empty main track", () => {
  const d = fixture();
  d.canvas_config = { width: 0, height: 0, ratio: "original" };
  const { project } = draftToProject(d, opts);
  assert.deepEqual([project.canvas.width, project.canvas.height], [1920, 1080]);
  const empty = draftToProject({ materials: {}, tracks: [], fps: 24, canvas_config: { width: 0, height: 0, ratio: "16:9" } });
  assert.equal(empty.project.tracks.length, 1);
  assert.equal(empty.project.tracks[0].main, true);
  assert.deepEqual([empty.project.canvas.width, empty.project.canvas.height], [1920, 1080]);
  assert.equal(empty.project.fps, 24);
});

test("helpers and invalid input", () => {
  assert.equal(mapRatio({ ratio: "235:100" }), "2.35:1");
  assert.equal(mapRatio({ ratio: "1125:2436" }), '5.8"');
  assert.equal(resolveDraftPath("##_draftpath_placeholder_X_##/a.png", "/d/"), "/d/a.png");
  assert.throws(() => draftToProject(null), /Not a CapCut draft/);
  assert.throws(() => draftToProject({ tracks: [] }), /missing tracks or materials/);
  const d = fixture();
  d.tracks[0].segments.push({ id: "bad", material_id: "nope", target_timerange: { start: 0, duration: 1 } });
  assert.ok(draftToProject(d, opts).warnings.some((w) => w.code === "missing-material"));
});

test("keyframes map to Openedit paths, y flips and unknown types warn", () => {
  const d = fixture();
  const kf = (type, ...points) => ({ property_type: type, keyframe_list: points.map(([time_offset, v, curveType = "Line"]) => ({ time_offset, values: [v], curveType })) });
  d.tracks[0].segments[0].common_keyframes = [
    kf("KFTypePositionX", [0, -0.5], [2000000, 0.5]),
    kf("KFTypePositionY", [0, 0.25]),
    kf("KFTypeScaleX", [0, 1], [1000000, 2, "Bezier"]),
    kf("KFTypeScaleY", [0, 1], [1000000, 2]),
    kf("KFTypeGlobalAlpha", [0, 2]),
    kf("KFTypeBrightness", [0, 1]),
  ];
  const { project, warnings } = draftToProject(d, opts);
  const a = project.tracks.find((t) => t.main).segments[0];
  assert.deepEqual(a.keyframes["transform.x"], [{ t: 0, v: -0.5, ease: "linear" }, { t: 2000000, v: 0.5, ease: "linear" }]);
  assert.equal(a.keyframes["transform.y"][0].v, -0.25);
  assert.equal(a.keyframes["transform.scale"][1].v, 2);
  assert.equal(a.keyframes["transform.scale"][1].ease, "easeInOut");
  assert.equal(a.keyframes["transform.scaleX"], undefined);
  assert.equal(a.keyframes.opacity[0].v, 1);
  assert.ok(warnings.some((w) => w.code === "keyframes" && /Brightness/.test(w.message)));
  assert.ok(warnings.some((w) => w.code === "keyframe-curves"));
});

test("custom canvas picks the preset with the same shape, else original", () => {
  const d = fixture();
  d.canvas_config = { width: 1280, height: 720, ratio: "custom" };
  assert.equal(draftToProject(d, opts).project.canvas.ratio, "16:9");
  d.canvas_config = { width: 1000, height: 600, ratio: "custom" };
  const { project } = draftToProject(d, opts);
  assert.deepEqual([project.canvas.width, project.canvas.height, project.canvas.ratio], [1000, 600, "original"]);
});
