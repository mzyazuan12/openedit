import test from "node:test";
import assert from "node:assert/strict";
import { parseSubtitles, toSrt } from "../src/engine/subtitles.js";

test("SRT, VTT and LRC round trip", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\n<i>World</i>\n";
  const cues = parseSubtitles(srt);
  assert.deepEqual(cues, [{ start: 1e6, end: 2.5e6, text: "Hello" }, { start: 3e6, end: 4e6, text: "World" }]);
  assert.deepEqual(parseSubtitles(toSrt(cues)), cues);
  assert.equal(parseSubtitles("WEBVTT\n\n00:01.000 --> 00:02.000 align:center\nHi\n")[0].start, 1e6);
  const lrc = parseSubtitles("[00:01.00]One\n[00:03.50]Two\n");
  assert.deepEqual(lrc.map((c) => [c.start, c.end, c.text]), [[1e6, 3.5e6, "One"], [3.5e6, 7.5e6, "Two"]]);
});
