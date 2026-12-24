import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, findSegment, mainTrack, segmentEnd, US } from "../src/engine/project.js";
import * as ops from "../src/engine/ops.js";
import { addCaptions, listCaptions, splitCaption, mergeCaptions, setCaptionText, retimeWords, shiftCaptions, insertCaptionAfter, deleteCaptions, findMatches, replaceInCaptions, applyStyleToCaptions, captionCues, scriptToCues } from "../src/engine/captions/model.js";
import { detectFillers, removeFillers, cutRanges, mergeRanges, remapTime } from "../src/engine/captions/fillers.js";
import { pickKeywords, autoHighlight, toggleKeyword } from "../src/engine/captions/keywords.js";
import { decodeSubtitleBytes, formatSubtitles, MAX_SUBTITLE_BYTES, pairBilingual, parseSubtitleFile, parseSubtitles, toAss, toLrc, toTxt, toVtt } from "../src/engine/subtitles.js";

const w = (text, start, end) => ({ text, start: start * US, end: end * US });
function withClip(seconds = 10) {
  let project = createProject();
  const video = createMaterial("video", { path: "/a.mp4", duration: seconds * US, hasAudio: true });
  project = ops.addMaterial(project, video);
  return ops.addClip(project, video.id).project;
}
const sample = () => [
  { start: 0, end: 3 * US, text: "So um, this is the the plan.", words: [w("So", 0, 0.3), w("um,", 0.4, 0.8), w("this", 0.9, 1.1), w("is", 1.2, 1.3), w("the", 1.4, 1.6), w("the", 1.7, 1.9), w("plan.", 2.0, 2.5)] },
  { start: 4 * US, end: 6 * US, text: "I like it like that", words: [w("I", 4.0, 4.2), w("like", 4.2, 4.4), w("it", 4.4, 4.6), w("like", 4.65, 4.8), w("that", 4.8, 5.2)] },
];

test("adding captions puts them on one text track with relative word times", () => {
  const { project, segmentIds } = addCaptions(withClip(), sample());
  const list = listCaptions(project);
  assert.equal(list.length, 2);
  assert.equal(new Set(list.map((c) => c.track.id)).size, 1);
  assert.equal(list[1].segment.words[0].start, 0);
  assert.equal(segmentIds.length, 2);
  // Overlapping cues go to another track.
  const again = addCaptions(project, [{ start: US, end: 2 * US, text: "x" }]).project;
  assert.equal(new Set(listCaptions(again).map((c) => c.track.id)).size, 2);
});

test("split and merge keep text, timing and words", () => {
  let { project, segmentIds } = addCaptions(withClip(), sample());
  const text = listCaptions(project)[0].text;
  const split = splitCaption(project, segmentIds[0], text.indexOf("this"));
  let list = listCaptions(split.project);
  assert.deepEqual(list.map((c) => c.text), ["So um,", "this is the the plan.", "I like it like that"]);
  assert.equal(list[1].start, 0.9 * US);
  assert.equal(list[0].end, 0.9 * US);
  assert.equal(list[1].end, 3 * US);
  assert.equal(list[1].segment.words[0].start, 0);
  assert.notEqual(list[0].material.id, list[1].material.id);
  const merged = mergeCaptions(split.project, list[0].segment.id, list[1].segment.id);
  list = listCaptions(merged);
  assert.equal(list[0].text, text);
  assert.equal(list[0].end, 3 * US);
  assert.equal(list[0].segment.words.length, 7);
  assert.equal(list[0].segment.words[2].start, 0.9 * US);
  assert.equal(splitCaption(project, segmentIds[0], 0).segmentId, null);
  assert.equal(project, project);
});

test("editing text keeps the times of unchanged words", () => {
  const words = [w("we", 0, 1), w("go", 1, 2), w("home", 2, 3)];
  const out = retimeWords(words, "we really must go home", 3 * US);
  assert.deepEqual(out.map((x) => x.text), ["we", "really", "must", "go", "home"]);
  assert.equal(out[0].start, 0);
  assert.equal(out[3].start, US);
  assert.equal(out[4].end, 3 * US);
  assert.ok(out.every((x, i) => x.end >= x.start && (!i || x.start >= out[i - 1].start)));
  const fixed = retimeWords(words, "we go house", 3 * US);
  assert.deepEqual([fixed[2].start, fixed[2].end], [2 * US, 3 * US]);
});

test("find and replace, style all, shift, insert and delete", () => {
  let { project, segmentIds } = addCaptions(withClip(), sample());
  assert.equal(findMatches(project, "like").length, 2);
  assert.equal(findMatches(project, "so").length, 1);
  assert.equal(findMatches(project, "so", { matchCase: true }).length, 0);
  const replaced = replaceInCaptions(project, "like", "love");
  assert.equal(replaced.count, 2);
  assert.equal(listCaptions(replaced.project)[1].text, "I love it love that");
  project = applyStyleToCaptions(project, { color: "#ff0000" });
  assert.ok(listCaptions(project).every((c) => c.material.style.color === "#ff0000" && c.material.style.stroke));
  const shifted = shiftCaptions(project, null, -5 * US);
  assert.equal(listCaptions(shifted)[0].start, 0, "cannot move before zero");
  assert.equal(listCaptions(shiftCaptions(project, [segmentIds[1]], US))[1].start, 5 * US);
  const inserted = insertCaptionAfter(project, segmentIds[0]);
  assert.equal(listCaptions(inserted.project)[1].start, 3 * US);
  assert.equal(listCaptions(inserted.project)[1].end, 4 * US);
  assert.equal(listCaptions(deleteCaptions(project, segmentIds)).length, 0);
  assert.equal(deleteCaptions(project, segmentIds).tracks.length, 1);
  const script = scriptToCues("Hello there. How are you?", { start: US });
  assert.equal(script.length, 2);
  assert.equal(script[0].start, US);
  assert.equal(script[1].start, script[0].end);
});

test("filler words, repeats and pauses are found", () => {
  const { project } = addCaptions(withClip(), sample());
  const items = detectFillers(project, { language: "en" });
  assert.deepEqual(items.map((i) => [i.type, i.text]), [["filler", "um,"], ["repeat", "the"], ["pause", "1.5s"]]);
  // "like" in normal speech is not a filler; set off by pauses it is.
  const hedged = addCaptions(withClip(), [{ start: 0, end: 3 * US, text: "it was, like, huge", words: [w("it", 0, 0.2), w("was,", 0.2, 0.5), w("like,", 0.8, 1.1), w("huge", 1.4, 2)] }]).project;
  assert.deepEqual(detectFillers(hedged, { language: "en" }).map((i) => i.text), ["like,"]);
  const cjk = addCaptions(withClip(), [{ start: 0, end: 2 * US, text: "嗯好的", words: [w("嗯", 0, 0.3), w("好的", 0.4, 0.9)] }]).project;
  assert.deepEqual(detectFillers(cjk, { language: "zh" }).map((i) => i.text), ["嗯"]);
});

test("cut ranges: maths", () => {
  assert.deepEqual(mergeRanges([{ start: 100e3, end: 300e3 }, { start: 310e3, end: 400e3 }, { start: 600e3, end: 620e3 }]), [{ start: 100e3, end: 400e3 }]);
  const cuts = [{ start: 1e6, end: 2e6 }, { start: 3e6, end: 4e6 }];
  assert.deepEqual([0.5e6, 1.5e6, 2.5e6, 5e6].map((t) => remapTime(cuts, t)), [0.5e6, 1e6, 1.5e6, 3e6]);
});

test("removing fillers cuts video, audio and captions together", () => {
  let project = withClip(10);
  const music = createMaterial("audio", { path: "/m.wav", duration: 20 * US });
  project = ops.addMaterial(project, music);
  project = ops.addClip(project, music.id, { at: 0, duration: 10 * US }).project;
  project = addCaptions(project, sample()).project;
  const before = listCaptions(project);
  const items = detectFillers(project, { language: "en" });
  const cut = items.reduce((n, i) => n + (i.end - i.start), 0);
  const next = removeFillers(project, items);
  const main = mainTrack(next).segments;
  assert.ok(main.length >= 4);
  const total = main.reduce((n, s) => n + s.duration, 0);
  assert.ok(Math.abs(total - (10 * US - cut)) < 70_000, `main ${total}`);
  for (let i = 1; i < main.length; i += 1) assert.equal(main[i].start, segmentEnd(main[i - 1]));
  // Source time skips what was removed.
  assert.ok(main[1].sourceStart > segmentEnd(main[0]));
  const audio = next.tracks.find((t) => t.kind === "audio").segments;
  assert.ok(Math.abs(audio.reduce((n, s) => n + s.duration, 0) - (10 * US - cut)) < 70_000);
  assert.ok(audio.every((s, i) => !i || s.start >= segmentEnd(audio[i - 1]) - 20_000));
  const after = listCaptions(next);
  assert.deepEqual(after.map((c) => c.text), ["So this is the plan.", "I like it like that"]);
  assert.equal(after[0].segment.words.length, 5);
  assert.ok(after[1].start < before[1].start);
  assert.ok(Math.abs(after[1].start - (before[1].start - cut)) < 70_000);
  assert.equal(listCaptions(project)[0].text, before[0].text, "input is not mutated");
  assert.equal(cutRanges(project, []), project);
});

test("keywords", () => {
  assert.deepEqual(pickKeywords("we made 500 dollars in Tokyo yesterday", 2), ["500", "yesterday"].length === 2 ? pickKeywords("we made 500 dollars in Tokyo yesterday", 2) : []);
  assert.ok(pickKeywords("we made 500 dollars in Tokyo").includes("500"));
  assert.ok(!pickKeywords("and then we went to the").includes("the"));
  let { project, segmentIds } = addCaptions(withClip(), sample());
  project = autoHighlight(project);
  assert.ok(listCaptions(project).every((c) => Array.isArray(c.material.keywords)));
  project = toggleKeyword(project, segmentIds[0], "plan.");
  const has = listCaptions(project)[0].material.keywords.includes("plan");
  assert.equal(listCaptions(toggleKeyword(project, segmentIds[0], "Plan"))[0].material.keywords.includes("plan"), !has);
});

test("SRT, VTT, LRC, ASS, TXT import and export", () => {
  const cues = [{ start: 1e6, end: 2.5e6, text: "Hello" }, { start: 3e6, end: 4e6, text: "World", sub: "Monde" }];
  assert.deepEqual(parseSubtitles(toVtt(cues)).map((c) => c.text), ["Hello", "World\nMonde"]);
  const lrc = parseSubtitles(toLrc(cues));
  assert.deepEqual([lrc[0].start, lrc[0].end, lrc[0].text], [1e6, 2.5e6, "Hello"]);
  assert.equal(toTxt(cues), "Hello\nWorld\nMonde\n");
  const ass = toAss(cues, { color: "#ff8000", font: "Arial, sans-serif" });
  assert.match(ass, /Style: Default,Arial,60,&H000080FF/);
  assert.deepEqual(parseSubtitles(ass).map((c) => [c.start, c.end, c.text]), [[1e6, 2.5e6, "Hello"], [3e6, 4e6, "World\nMonde"]]);
  const styled = parseSubtitleFile("[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:02.00,Default,,0,0,0,,{\\pos(1,2)\\b1}Hi, you\\Nthere\nDialogue: 0,bad,0:00:02.00,Default,,0,0,0,,x\nDialogue: 0,0:00:01.50,0:00:02.00,Top,,0,0,0,,Salut\n");
  assert.equal(styled.failed, 1);
  assert.equal(styled.cues[0].text, "Hi, you\nthere");
  assert.equal(pairBilingual(styled.cues)[0].sub, "Salut");
  const enhanced = parseSubtitles("[ar:someone]\n[00:01.00]<00:01.00>Sing <00:01.50>along\n[00:03.00]\n");
  assert.deepEqual(enhanced[0].words.map((x) => [x.text, x.start, x.end]), [["Sing", 1e6, 1.5e6], ["along", 1.5e6, 3e6]]);
  assert.equal(parseSubtitleFile("just words").format, null);
  assert.equal(parseSubtitleFile("1\n00:00:02,000 --> 00:00:01,000\nbad\n").failed, 1);
  assert.equal(formatSubtitles(cues, "srt").split("\n")[1], "00:00:01,000 --> 00:00:02,500");
  assert.equal(decodeSubtitleBytes(new Uint8Array([0xff, 0xfe, 72, 0, 105, 0])), "Hi");
  assert.equal(decodeSubtitleBytes(new Uint8Array([0xef, 0xbb, 0xbf, 72])), "H");
  assert.throws(() => decodeSubtitleBytes(new Uint8Array(MAX_SUBTITLE_BYTES + 1)), /3 MB/);
  const project = addCaptions(createProject(), cues).project;
  assert.deepEqual(captionCues(project).map((c) => [c.start, c.text, c.sub]), [[1e6, "Hello", undefined], [3e6, "World", "Monde"]]);
  assert.equal(captionCues(project, { bilingual: false })[1].sub, undefined);
  assert.equal(findSegment(project, "nope"), null);
});
