"use strict";
// Audio files for the editor: extract a video's sound, and keep generated
// audio (music beds) on disk. Register with register(ipcMain, ctx).

const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { run } = require("../bins");
const { probeFile } = require("../probe");

const US = 1_000_000;
const MAX_SAVE_BYTES = 300 * 1024 * 1024;

const digest = (...parts) => crypto.createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 16);

// 16-bit WAV of the first audio stream, optionally of a range (µs).
function extractArgs({ input, start = 0, duration = 0, output }) {
  const args = ["-hide_banner", "-nostdin", "-v", "error", "-y"];
  if (start > 0) args.push("-ss", (start / US).toFixed(6));
  if (duration > 0) args.push("-t", (duration / US).toFixed(6));
  args.push("-i", input, "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", "-f", "wav", output);
  return args;
}

function createAudioFiles({ ffmpegPath, directory }) {
  async function extract({ path: input, start = 0, duration = 0 } = {}) {
    if (typeof input !== "string" || !path.isAbsolute(input)) throw new Error("extract() needs a file path");
    const stat = await fsp.stat(input);
    await fsp.mkdir(directory, { recursive: true });
    const output = path.join(directory, `audio-${digest(input, stat.mtimeMs, stat.size, start, duration)}.wav`);
    const ready = await fsp.stat(output).catch(() => null);
    if (!ready) {
      const partial = `${output}.part`;
      try {
        await run(ffmpegPath, extractArgs({ input, start, duration, output: partial }));
        await fsp.rename(partial, output);
      } finally {
        await fsp.rm(partial, { force: true });
      }
    }
    return { path: output, duration: (await probeFile(output)).duration };
  }

  async function save({ bytes, name = "audio", ext = "wav" } = {}) {
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error("save() needs audio bytes");
    if (bytes.length > MAX_SAVE_BYTES) throw new Error("That audio file is too large.");
    const safe = String(name).replace(/[^a-z0-9-]+/gi, "-").slice(0, 40) || "audio";
    const extension = ["wav", "webm", "m4a", "mp3"].includes(ext) ? ext : "wav";
    await fsp.mkdir(directory, { recursive: true });
    const output = path.join(directory, `${safe}-${crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 16)}.${extension}`);
    await fsp.writeFile(output, bytes);
    return { path: output };
  }

  return { extract, save };
}

function register(ipcMain, ctx) {
  const files = createAudioFiles({ ffmpegPath: ctx.ffmpegPath, directory: path.join(ctx.app.getPath("userData"), "generated") });
  ipcMain.handle("audio:extract", (_event, options) => files.extract(options));
  ipcMain.handle("audio:save", (_event, options) => files.save(options));
}

module.exports = { register, createAudioFiles, extractArgs };
