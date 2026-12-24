"use strict";
// Text to speech: voice list (Kokoro-82M + macOS system voices), text
// chunking, and macOS `say` synthesis. Kokoro itself runs in a worker
// (tasks/kokoro.js).

const fsp = require("node:fs/promises");
const path = require("node:path");
const { clamp } = require("./util");

// Kokoro-82M v1.0 voices that kokoro-js can phonemise (English). Ordered by
// the model card's quality grade so the best voice comes first.
const KOKORO_VOICES = [
  ["af_heart", "Heart", "F", "A"], ["af_bella", "Bella", "F", "A-"], ["af_nicole", "Nicole", "F", "B-"],
  ["af_aoede", "Aoede", "F", "C+"], ["af_kore", "Kore", "F", "C+"], ["af_sarah", "Sarah", "F", "C+"],
  ["af_alloy", "Alloy", "F", "C"], ["af_nova", "Nova", "F", "C"], ["af_sky", "Sky", "F", "C-"],
  ["af_jessica", "Jessica", "F", "D"], ["af_river", "River", "F", "D"],
  ["am_fenrir", "Fenrir", "M", "C+"], ["am_michael", "Michael", "M", "C+"], ["am_puck", "Puck", "M", "C+"],
  ["am_echo", "Echo", "M", "D"], ["am_eric", "Eric", "M", "D"], ["am_liam", "Liam", "M", "D"],
  ["am_onyx", "Onyx", "M", "D"], ["am_santa", "Santa", "M", "D-"], ["am_adam", "Adam", "M", "F+"],
  ["bf_emma", "Emma", "F", "B-"], ["bf_isabella", "Isabella", "F", "C"], ["bf_alice", "Alice", "F", "D"],
  ["bf_lily", "Lily", "F", "D"], ["bm_fable", "Fable", "M", "C"], ["bm_george", "George", "M", "C"],
  ["bm_lewis", "Lewis", "M", "D+"], ["bm_daniel", "Daniel", "M", "D"],
];

const KOKORO_GROUPS = { a: ["en-US", "English (US)"], b: ["en-GB", "English (UK)"] };

function kokoroVoices() {
  return KOKORO_VOICES.map(([id, name, gender, grade]) => {
    const [language, group] = KOKORO_GROUPS[id[0]];
    return { id: `kokoro:${id}`, name, language, group, gender: gender === "F" ? "female" : "male", engine: "kokoro", quality: grade };
  });
}

const DEFAULT_VOICE = "kokoro:af_heart";

// `say -v '?'` lines: "<name> <locale> # <sample>"; names may contain spaces
// and parentheses ("Eddy (English (UK))").
function parseSayVoices(output) {
  const voices = [];
  const seen = new Set();
  for (const line of String(output || "").split("\n")) {
    const m = /^(.*\S)\s+([a-z]{2,3}[_-][A-Za-z0-9]{2,4})\s+#/.exec(line);
    if (!m) continue;
    const name = m[1].trim();
    if (seen.has(name)) continue;
    seen.add(name);
    voices.push({ id: `system:${name}`, name, language: m[2].replace("_", "-"), group: "System voices", engine: "system" });
  }
  return voices;
}

function parseVoiceId(id) {
  const value = String(id || DEFAULT_VOICE);
  if (value.startsWith("system:")) return { engine: "system", name: value.slice(7) };
  const name = value.startsWith("kokoro:") ? value.slice(7) : value;
  if (!KOKORO_VOICES.some(([v]) => v === name)) throw new Error(`Unknown voice: ${value}`);
  return { engine: "kokoro", name };
}

const ABBREVIATIONS = new Set(["mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "e.g", "i.e", "no", "fig", "approx", "inc", "ltd", "co"]);

// Splits text into sentences. A sentence ends at . ! ? … followed by a space
// or the end (not after an abbreviation or inside a number), at CJK
// terminators, or at a line break. Returns [{ text, paragraph }].
function splitSentences(text) {
  const out = [];
  let start = 0;
  const push = (end, paragraph) => {
    const t = text.slice(start, end).trim();
    if (t) out.push({ text: t, paragraph });
    start = end;
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\n") {
      push(i, true); // a line break ends the sentence with a longer pause
      continue;
    }
    if ("。！？".includes(ch)) {
      let j = i + 1;
      while (j < text.length && "”’」』)".includes(text[j])) j += 1;
      push(j, false);
      i = j - 1;
      continue;
    }
    if (".!?…".includes(ch)) {
      let j = i + 1;
      while (j < text.length && ".!?…".includes(text[j])) j += 1;
      while (j < text.length && "\"'”’»)]".includes(text[j])) j += 1;
      if (j < text.length && !/\s/.test(text[j])) continue; // 3.5, e.g.x, URLs
      if (ch === ".") {
        const word = /([\p{L}.]+)$/u.exec(text.slice(start, i));
        if (word && ABBREVIATIONS.has(word[1].toLowerCase())) continue;
        if (word && /^\p{Lu}$/u.test(word[1])) continue; // initials: "J. Smith"
      }
      push(j, false);
      i = j - 1;
    }
  }
  push(text.length, false);
  return out;
}

// Strips what a voice should not read: emoji, markup-like symbols, runs of spaces.
function cleanText(text) {
  return String(text || "")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}]+/gu, " ")
    .replace(/[#*_~`<>|^\\]/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

// Splits text into chunks a TTS model can read in one go: sentences, with long
// sentences broken at clause punctuation and then between words.
// Returns [{ text, pause }] (pause in seconds after the chunk).
function chunkText(text, { maxChars = 280 } = {}) {
  const clean = cleanText(text);
  const chunks = [];
  const pushLong = (sentence, endPause) => {
    let rest = sentence.trim();
    while (rest.length > maxChars) {
      const window = rest.slice(0, maxChars);
      let cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(": "), window.lastIndexOf("，"), window.lastIndexOf(" — "));
      if (cut < maxChars * 0.4) cut = window.lastIndexOf(" ");
      if (cut <= 0) cut = maxChars - 1;
      chunks.push({ text: rest.slice(0, cut + 1).trim(), pause: 0.12 });
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) chunks.push({ text: rest, pause: endPause });
  };
  const sentences = splitSentences(clean);
  for (const sentence of sentences) {
    if (/[\p{L}\p{N}]/u.test(sentence.text)) pushLong(sentence.text, sentence.paragraph ? 0.45 : 0.25);
  }
  return chunks;
}

// Synthesises with a macOS system voice; speed is applied afterwards with
// atempo (keeps pitch). Writes a 24 kHz mono WAV.
async function sayToWav({ name, text, speed, output, tempDir, run, ffmpegPath, atempoChain }) {
  const textFile = path.join(tempDir, "text.txt");
  const aiff = path.join(tempDir, "say.aiff");
  await fsp.writeFile(textFile, cleanText(text), "utf8");
  await run("/usr/bin/say", ["-v", name, "-o", aiff, "-f", textFile]);
  const filters = ["aresample=24000", ...atempoChain(clamp(Number(speed) || 1, 0.5, 2))];
  const tmp = `${output}.tmp.wav`;
  await run(ffmpegPath, ["-hide_banner", "-nostdin", "-v", "error", "-y", "-i", aiff, "-af", filters.join(","), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", "-f", "wav", tmp]);
  await fsp.rename(tmp, output);
}

module.exports = { KOKORO_VOICES, kokoroVoices, parseSayVoices, parseVoiceId, splitSentences, chunkText, cleanText, sayToWav, DEFAULT_VOICE };
