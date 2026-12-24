"use strict";
// IPC for the export window, the export dialog and the still-frame dialog:
// sequential source decoding, folder choice, free space, and writing the
// caption and picture files that do not go through an export job.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createDecoderPool, freePath, toBuffer } = require("../export");

const TEXT_EXT = new Set([".srt", ".txt"]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg"]);

function checkedPath(file, allowed) {
  if (typeof file !== "string" || !path.isAbsolute(file)) throw new Error("An absolute file path is required");
  if (!allowed.has(path.extname(file).toLowerCase())) throw new Error(`Cannot write ${path.extname(file) || "this file type"} here`);
  return file;
}

async function writeUnique(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const target = freePath(file);
  await fsp.writeFile(target, data, { flag: "wx" });
  return target;
}

// The folder an export goes to, and how much room it has.
async function folderInfo(folder) {
  let probe = folder;
  while (probe && !fs.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
  try {
    const stat = await fsp.statfs(probe);
    return { exists: fs.existsSync(folder), free: stat.bavail * stat.bsize };
  } catch {
    return { exists: fs.existsSync(folder), free: null };
  }
}

function register(ipcMain, ctx = {}) {
  const pool = createDecoderPool({ ffmpegPath: ctx.ffmpegPath, ffprobePath: ctx.ffprobePath });
  const watched = new Set();

  // Decoders die with the window that opened them.
  function ownerOf(event) {
    const sender = event.sender;
    if (!watched.has(sender.id)) {
      watched.add(sender.id);
      const drop = () => pool.closeOwner(sender.id);
      sender.once("destroyed", () => {
        watched.delete(sender.id);
        drop();
      });
      sender.on("render-process-gone", drop);
    }
    return sender.id;
  }

  ipcMain.handle("xport:decode-open", (event, options) => pool.open({ ...(options || {}), owner: ownerOf(event) }));
  ipcMain.handle("xport:decode-frame", async (_event, id, index) => {
    const result = await pool.frame(id, index);
    return { index: result.index, data: result.data };
  });
  ipcMain.handle("xport:decode-close", (_event, id) => pool.close(id));

  ipcMain.handle("xport:choose-folder", async (event, { defaultPath, title } = {}) => {
    const { dialog } = require("electron");
    const window = ctx.BrowserWindow?.fromWebContents(event.sender) || undefined;
    const result = await dialog.showOpenDialog(window, {
      title: title || "Select exporting path",
      defaultPath: defaultPath || ctx.app?.getPath("videos"),
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : result.filePaths[0] || null;
  });
  ipcMain.handle("xport:folder-info", (_event, folder) => folderInfo(String(folder || "")));
  ipcMain.handle("xport:write-text", (_event, file, text) => writeUnique(checkedPath(file, TEXT_EXT), String(text)));
  ipcMain.handle("xport:write-image", (_event, file, bytes) => writeUnique(checkedPath(file, IMAGE_EXT), toBuffer(bytes)));

  ctx.app?.on?.("will-quit", () => pool.closeAll());
  return pool;
}

module.exports = { register, checkedPath, folderInfo, writeUnique };
