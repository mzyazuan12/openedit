"use strict";
// Caption segmentation and Whisper output parsing (src/main/ai/cues.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { maxCharsFor, splitCues, wordsFromWhisperCpp, wordsFromChunks, joinWords, textLength } = require("../src/main/ai/cues");

// words from (text, startSec, endSec) triples
const W = (...items) => items.map(([text, s, e], i) => ({ text, start: Math.round(s * 1e6), end: Math.round(e * 1e6), space: i > 0 }));

function sequence(text, { start = 0, wordDur = 0.3, gap = 0.05 } = {}) {
  let t = start;
  return text.split(" ").map((w, i) => {
    const word = { text: w, start: Math.round(t * 1e6), end: Math.round((t + wordDur) * 1e6), space: i > 0 };
    t += wordDur + gap;
    return word;
  });
}

test("max characters per line follow the language groups", () => {
  assert.equal(maxCharsFor("zh"), 15);
  assert.equal(maxCharsFor("zh-CN"), 15);
  assert.equal(maxCharsFor("ja"), 32);
  assert.equal(maxCharsFor("ko"), 32);
  assert.equal(maxCharsFor("th"), 32);
  assert.equal(maxCharsFor("en"), 55);
  assert.equal(maxCharsFor("es"), 55);
  assert.equal(maxCharsFor("sv"), 60);
  assert.equal(maxCharsFor("uk"), 60);
  assert.equal(maxCharsFor(null), 55);
});

test("a sentence end starts a new caption", () => {
  const cues = splitCues(W(["Hello", 0, 0.4], ["there.", 0.45, 0.8], ["How", 0.9, 1.1], ["are", 1.15, 1.3], ["you?", 1.35, 1.7]));
  assert.deepEqual(cues.map((c) => c.text), ["Hello there.", "How are you?"]);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[1].words.length, 3);
});

test("a pause of 0.8 s or more always splits; short pauses do not", () => {
  const cues = splitCues(W(["one", 0, 0.3], ["two", 0.35, 0.6], ["three", 1.5, 1.8], ["four", 1.85, 2.1]));
  assert.deepEqual(cues.map((c) => c.text), ["one two", "three four"]);
  const joined = splitCues(W(["one", 0, 0.3], ["two", 0.35, 0.6], ["three", 0.9, 1.2]));
  assert.equal(joined.length, 1);
});

test("lines never exceed the character limit and prefer clause breaks", () => {
  const words = sequence("When the sun goes down over the quiet harbour, the fishermen pull their boats onto the sand and walk home slowly together", { wordDur: 0.25, gap: 0.03 });
  const cues = splitCues(words, { language: "en" });
  assert.ok(cues.length >= 3);
  for (const c of cues) assert.ok(textLength(c.text) <= 55, `${c.text} (${c.text.length})`);
  assert.ok(cues[0].text.endsWith("harbour,"), cues[0].text);
  // Every word appears once, in order.
  assert.equal(cues.map((c) => c.text).join(" "), joinWords(words));
});

test("maxWords limits words per caption", () => {
  const cues = splitCues(sequence("a b c d e f g"), { maxWords: 3 });
  assert.deepEqual(cues.map((c) => c.words.length), [3, 3, 1]);
});

test("cue times are on the timeline (offset), ordered and non-overlapping", () => {
  const cues = splitCues(sequence("This is one. This is two. And this is the third sentence here."), { offset: 5_000_000 });
  assert.equal(cues[0].start, 5_000_000);
  for (let i = 0; i < cues.length; i += 1) {
    const c = cues[i];
    assert.ok(Number.isInteger(c.start) && Number.isInteger(c.end));
    assert.ok(c.end > c.start);
    for (const w of c.words) assert.ok(w.start >= c.start && w.end <= c.end);
    if (i > 0) assert.ok(c.start >= cues[i - 1].end);
  }
  // Captions stay up 0.3 s into the following silence.
  const last = cues[cues.length - 1];
  assert.equal(last.end, last.words[last.words.length - 1].end + 300_000);
});

test("long monologues are cut under 7 s", () => {
  const words = sequence("so we went on and on and on and on and on and on and on and on", { wordDur: 0.6, gap: 0.1 });
  const cues = splitCues(words);
  for (const c of cues) assert.ok(c.words[c.words.length - 1].end - c.words[0].start <= 7_000_000);
});

test("Chinese captions join without spaces and wrap at 15 characters", () => {
  const chars = "你好我的名字是婷婷今天天气很好我们去公园散步吧".split("");
  const words = chars.map((ch, i) => ({ text: ch, start: i * 200_000, end: i * 200_000 + 180_000, space: false }));
  const cues = splitCues(words, { language: "zh" });
  assert.ok(cues.length >= 2);
  for (const c of cues) {
    assert.ok(textLength(c.text) <= 15);
    assert.ok(!c.text.includes(" "));
  }
});

// Trimmed whisper.cpp -ojf output.
const WHISPER_JSON = {
  result: { language: "en" },
  transcription: [
    {
      text: " Open edit makes captions, then it's done.",
      tokens: [
        { text: "[_BEG_]", offsets: { from: 0, to: 0 } },
        { text: " Open", offsets: { from: 80, to: 290 } },
        { text: "E", offsets: { from: 290, to: 360 } },
        { text: "dit", offsets: { from: 360, to: 570 } },
        { text: " makes", offsets: { from: 570, to: 930 } },
        { text: " captions", offsets: { from: 930, to: 1510 } },
        { text: ",", offsets: { from: 2500, to: 2530 } },
        { text: " then", offsets: { from: 2530, to: 2870 } },
        { text: " it", offsets: { from: 2870, to: 2990 } },
        { text: "'s", offsets: { from: 2990, to: 3100 } },
        { text: " done", offsets: { from: 3100, to: 3400 } },
        { text: ".", offsets: { from: 3500, to: 3500 } },
        { text: "[_TT_175]", offsets: { from: 3500, to: 3500 } },
      ],
    },
    { text: " [BLANK_AUDIO]", tokens: [{ text: " [", offsets: { from: 4000, to: 4100 } }, { text: "BL", offsets: { from: 4100, to: 4200 } }, { text: "ANK_AUDIO]", offsets: { from: 4200, to: 5000 } }] },
  ],
};

test("whisper.cpp tokens merge into words with µs times", () => {
  const words = wordsFromWhisperCpp(WHISPER_JSON);
  assert.deepEqual(words.map((w) => w.text), ["OpenEdit", "makes", "captions,", "then", "it's", "done."]);
  assert.deepEqual([words[0].start, words[0].end], [80_000, 570_000]);
  // Punctuation does not stretch a word into the following pause.
  assert.equal(words[2].end, 1_510_000);
  assert.equal(words[4].end, 3_100_000);
  // The 1 s pause after "captions," splits the caption.
  const cues = splitCues(words, { language: "en" });
  assert.deepEqual(cues.map((c) => c.text), ["OpenEdit makes captions,", "then it's done."]);
});

test("whisper.cpp tokens in a language without spaces are separate words", () => {
  const json = {
    result: { language: "zh" },
    transcription: [{ text: "你好,我的名字", tokens: [{ text: "你好", offsets: { from: 10, to: 400 } }, { text: ",", offsets: { from: 430, to: 430 } }, { text: "我的", offsets: { from: 860, to: 1200 } }, { text: "名", offsets: { from: 1290, to: 1500 } }, { text: "字", offsets: { from: 1500, to: 1700 } }] }],
  };
  const words = wordsFromWhisperCpp(json);
  assert.deepEqual(words.map((w) => w.text), ["你好,", "我的", "名", "字"]);
  assert.equal(splitCues(words, { language: "zh" })[0].text, "你好,我的名字");
});

test("transformers.js chunks become words", () => {
  const words = wordsFromChunks([
    { text: " Hola,", timestamp: [0, 0.24] },
    { text: " me", timestamp: [0.54, 0.64] },
    { text: " llamo", timestamp: [0.64, 0.86] },
    { text: "!", timestamp: [0.86, 0.9] },
    { text: " (music)", timestamp: [1, 2] },
  ]);
  assert.deepEqual(words.map((w) => w.text), ["Hola,", "me", "llamo!"]);
  assert.deepEqual([words[1].start, words[1].end], [540_000, 640_000]);
});
