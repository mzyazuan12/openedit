"use strict";
// Saves caption files through a native save dialog.
//   captions:save({ name, content, encoding, path? }) -> { path } | { canceled }

const fsp = require("node:fs/promises");
const path = require("node:path");

const FORMATS = { srt: "SubRip", vtt: "WebVTT", lrc: "Lyrics", txt: "Text", ass: "Advanced SubStation" };
const ENCODINGS = new Set(["utf-8", "utf-8-bom", "utf-16le"]);

function encodeCaptionText(content, encoding = "utf-8") {
  const text = String(content);
  if (!ENCODINGS.has(encoding)) throw new Error(`Unsupported encoding: ${encoding}`);
  if (encoding === "utf-16le") return Buffer.from(`\uFEFF${text}`, "utf16le");
  return Buffer.from(encoding === "utf-8-bom" ? `\uFEFF${text}` : text, "utf8");
}

function register(ipcMain, ctx = {}) {
  ipcMain.handle("captions:save", async (event, { name = "captions.srt", content = "", encoding = "utf-8", path: target = null } = {}) => {
    const extension = path.extname(String(target || name)).slice(1).toLowerCase();
    if (!FORMATS[extension]) throw new Error("Captions can be saved as SRT, VTT, LRC, TXT or ASS.");
    const data = encodeCaptionText(content, encoding);
    let file = target;
    if (!file) {
      const { dialog } = require("electron");
      const parent = ctx.BrowserWindow?.fromWebContents(event.sender);
      const options = { title: "Export captions", defaultPath: path.basename(String(name)), filters: [{ name: FORMATS[extension], extensions: [extension] }] };
      const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { canceled: true };
      file = result.filePath;
    }
    await fsp.writeFile(file, data);
    return { path: file };
  });
}

module.exports = { register, encodeCaptionText };
