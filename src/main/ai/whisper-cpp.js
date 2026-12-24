"use strict";
// whisper.cpp command-line engine (fast, Metal on Apple Silicon). Used for
// captions when `whisper-cli` is installed (e.g. `brew install whisper-cpp`).

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawnProcess } = require("./util");

const SEARCH_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

// $OPENEDIT_WHISPER_CLI, then PATH, then the usual Homebrew locations (apps
// started from Finder do not get the shell's PATH).
function findWhisperCli(env = process.env) {
  if (env.OPENEDIT_WHISPER_CLI !== undefined) return env.OPENEDIT_WHISPER_CLI && isExecutable(env.OPENEDIT_WHISPER_CLI) ? env.OPENEDIT_WHISPER_CLI : null;
  const names = process.platform === "win32" ? ["whisper-cli.exe"] : ["whisper-cli"];
  const dirs = [...String(env.PATH || "").split(path.delimiter).filter(Boolean), ...SEARCH_DIRS];
  for (const dir of dirs) {
    for (const name of names) {
      const p = path.join(dir, name);
      if (isExecutable(p)) return p;
    }
  }
  return null;
}

function whisperArgs({ model, input, outBase, language, threads = Math.min(8, os.cpus().length) }) {
  return ["-m", model, "-f", input, "-l", language || "auto", "-t", String(threads), "-ojf", "-of", outBase, "-np", "-pp"];
}

// Runs whisper-cli; onProgress(0..1). Resolves the parsed full JSON.
async function transcribe({ bin, model, input, language, tempDir, onProgress, signal }) {
  const outBase = path.join(tempDir, "transcript");
  await spawnProcess(bin, whisperArgs({ model, input, outBase, language }), {
    signal,
    onStderrLine: (line) => {
      const m = /progress\s*=\s*(\d+)%/.exec(line);
      if (m && onProgress) onProgress(Number(m[1]) / 100);
    },
  });
  const raw = await fsp.readFile(`${outBase}.json`);
  // Invalid UTF-8 from split byte tokens decodes to U+FFFD instead of failing.
  return JSON.parse(new TextDecoder("utf-8").decode(raw));
}

module.exports = { findWhisperCli, whisperArgs, transcribe };
