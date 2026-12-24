"use strict";
// Generated library media and templates on disk.
//
// Video: the renderer draws frames and streams raw RGBA here; FFmpeg encodes
// H.264 (opaque) or VP9 with alpha. Files are named after what produced them,
// so asking for the same asset again is immediate.
//   library:video-begin({ key, width, height, fps, alpha, repeat }) -> { done, path, duration } | { id }
//   library:video-frame(id, Uint8Array) -> true
//   library:video-finish(id) -> { path, duration, width, height, fps }
//   library:video-cancel(id)
// Templates live in <userData>/library/templates/<id>/ with their media copied
// beside them, so they keep working when the original files move.
//   library:templates-list() -> [template]
//   library:template-save(template) -> template
//   library:template-delete(id)

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { run, processError } = require("../bins");

const VERSION = 1;
const MAX_SIDE = 4096;
const MAX_FRAMES = 1800;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const US = 1_000_000;

const digest = (value) => crypto.createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 20);

function checkSpec({ key, width, height, fps = 30, alpha = false, repeat = 1 } = {}) {
  const side = (v) => Number.isInteger(v) && v >= 2 && v <= MAX_SIDE && v % 2 === 0;
  if (typeof key !== "string" || !key) throw new Error("A key is required");
  if (!side(width) || !side(height)) throw new Error("Width and height must be even numbers up to 4096");
  if (!(fps > 0 && fps <= 60)) throw new Error("Unsupported frame rate");
  if (!(Number.isInteger(repeat) && repeat >= 1 && repeat <= 100)) throw new Error("Unsupported repeat count");
  return { key, width, height, fps, alpha: Boolean(alpha), repeat };
}

function encodeArgs({ width, height, fps, alpha }, output) {
  const input = ["-hide_banner", "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", "-an"];
  if (alpha) {
    return [...input, "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "28", "-deadline", "good", "-cpu-used", "5", "-row-mt", "1", "-auto-alt-ref", "0", "-g", String(Math.round(fps)), "-metadata:s:v:0", "alpha_mode=1", "-f", "webm", output];
  }
  return [...input, "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-g", String(Math.round(fps)),
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-f", "mp4", output];
}

function createLibrary({ ffmpegPath, directory }) {
  const videos = path.join(directory, "videos");
  const templates = path.join(directory, "templates");
  const jobs = new Map();

  async function videoBegin(options, owner = null) {
    const spec = checkSpec(options);
    await fsp.mkdir(videos, { recursive: true });
    const output = path.join(videos, `${digest([VERSION, spec])}.${spec.alpha ? "webm" : "mp4"}`);
    const meta = `${output}.json`;
    try {
      const saved = JSON.parse(await fsp.readFile(meta, "utf8"));
      await fsp.access(output);
      return { done: true, ...saved, path: output };
    } catch {}
    const id = crypto.randomUUID();
    const cycle = path.join(videos, `${id}.part.${spec.alpha ? "webm" : "mp4"}`);
    const child = spawn(ffmpegPath, encodeArgs(spec, cycle).filter((a) => a !== "-nostdin"), { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    const job = { id, spec, output, cycle, meta, child, frames: 0, error: "", owner };
    job.closed = new Promise((resolve) => {
      child.on("error", (e) => { job.error = e.message; resolve(-1); });
      child.on("close", resolve);
    });
    child.stderr.on("data", (d) => { job.error = (job.error + d).slice(-4000); });
    child.stdin.on("error", () => {});
    jobs.set(id, job);
    return { id };
  }

  function jobOf(id) {
    const job = jobs.get(id);
    if (!job) throw new Error("That render is no longer running.");
    return job;
  }

  async function videoFrame(id, data) {
    const job = jobOf(id);
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (bytes.length !== job.spec.width * job.spec.height * 4) throw new Error("Frame has the wrong size");
    if (job.frames >= MAX_FRAMES) throw new Error("Too many frames");
    if (job.child.exitCode != null) throw processError(ffmpegPath, job.child.exitCode, job.error);
    job.frames += 1;
    if (!job.child.stdin.write(bytes)) {
      await new Promise((resolve) => {
        const done = () => { job.child.stdin.off("drain", done); job.child.off("close", done); resolve(); };
        job.child.stdin.on("drain", done);
        job.child.on("close", done);
      });
    }
    return true;
  }

  async function videoCancel(id) {
    const job = jobs.get(id);
    if (!job) return false;
    jobs.delete(id);
    job.child.kill("SIGKILL");
    await job.closed;
    await fsp.rm(job.cycle, { force: true });
    return true;
  }

  async function videoFinish(id) {
    const job = jobOf(id);
    const { spec } = job;
    const full = `${job.cycle}.loop${path.extname(job.output)}`;
    try {
      if (!job.frames) throw new Error("No frames were drawn");
      job.child.stdin.end();
      const code = await job.closed;
      if (code !== 0) throw processError(ffmpegPath, code, job.error);
      let made = job.cycle;
      if (spec.repeat > 1) {
        // Copying the packets repeats the loop without encoding it again.
        await run(ffmpegPath, ["-hide_banner", "-v", "error", "-y", "-stream_loop", String(spec.repeat - 1), "-i", job.cycle, "-c", "copy", ...(spec.alpha ? ["-metadata:s:v:0", "alpha_mode=1"] : ["-movflags", "+faststart"]), full]);
        made = full;
      }
      await fsp.rename(made, job.output);
      const info = { duration: Math.round((job.frames * spec.repeat * US) / spec.fps), width: spec.width, height: spec.height, fps: spec.fps };
      await fsp.writeFile(job.meta, JSON.stringify(info));
      return { ...info, path: job.output };
    } finally {
      jobs.delete(id);
      await fsp.rm(job.cycle, { force: true });
      await fsp.rm(full, { force: true });
    }
  }

  // ---------------------------------------------------------------- templates

  const dirOf = (id) => {
    if (!ID_RE.test(String(id))) throw new Error("Invalid template id");
    return path.join(templates, id);
  };

  // Every material of the template, including those inside compound clips.
  const materialsOf = (template) => Object.values(template.project?.materials || {});

  async function saveTemplate(template) {
    if (!template || template.format !== "openedit-template") throw new Error("Not an Openedit template");
    const dir = dirOf(template.id);
    const assets = path.join(dir, "assets");
    await fsp.mkdir(assets, { recursive: true });
    const copy = structuredClone(template);
    const copied = new Map();
    async function keep(file) {
      if (typeof file !== "string" || !path.isAbsolute(file)) return file; // data URLs and empty values
      if (path.dirname(file) === assets) return file;
      if (!copied.has(file)) {
        const target = path.join(assets, `${digest(file)}${path.extname(file)}`);
        await fsp.copyFile(file, target);
        copied.set(file, target);
      }
      return copied.get(file);
    }
    for (const material of materialsOf(copy)) {
      if (material.placeholder || !material.path) continue;
      try {
        material.path = await keep(material.path);
      } catch (error) {
        await fsp.rm(dir, { recursive: true, force: true });
        throw new Error(`Could not copy ${material.name || "a file"} into the template: ${error.message}`);
      }
    }
    await fsp.writeFile(path.join(dir, "template.json.tmp"), JSON.stringify(copy));
    await fsp.rename(path.join(dir, "template.json.tmp"), path.join(dir, "template.json"));
    return copy;
  }

  async function listTemplates() {
    const names = await fsp.readdir(templates).catch(() => []);
    const all = await Promise.all(names.filter((n) => ID_RE.test(n)).map(async (name) => {
      try {
        return JSON.parse(await fsp.readFile(path.join(templates, name, "template.json"), "utf8"));
      } catch {
        return null;
      }
    }));
    return all.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
  }

  // Renames in place; the media stays where it is.
  async function renameTemplate(id, name) {
    const file = path.join(dirOf(id), "template.json");
    const data = JSON.parse(await fsp.readFile(file, "utf8"));
    data.name = String(name || "").trim().slice(0, 100) || data.name;
    await fsp.writeFile(file, JSON.stringify(data));
    return data;
  }

  // Projects made from a template point at its media, so deleting a template
  // keeps the media and only removes it from the list.
  async function deleteTemplate(id) {
    await fsp.rm(path.join(dirOf(id), "template.json"), { force: true });
    return true;
  }

  async function cancelOwner(owner) {
    for (const job of [...jobs.values()]) if (job.owner === owner) await videoCancel(job.id);
  }

  return { videoBegin, videoFrame, videoFinish, videoCancel, cancelOwner, saveTemplate, listTemplates, renameTemplate, deleteTemplate, existsSync: fs.existsSync };
}

function register(ipcMain, ctx) {
  const library = createLibrary({ ffmpegPath: ctx.ffmpegPath, directory: path.join(ctx.app.getPath("userData"), "library") });
  const watched = new Set();
  ipcMain.handle("library:video-begin", (event, options) => {
    const sender = event.sender;
    if (!watched.has(sender.id)) {
      watched.add(sender.id);
      sender.once("destroyed", () => { watched.delete(sender.id); library.cancelOwner(sender.id); });
    }
    return library.videoBegin(options, sender.id);
  });
  ipcMain.handle("library:video-frame", (_event, id, data) => library.videoFrame(id, data));
  ipcMain.handle("library:video-finish", (_event, id) => library.videoFinish(id));
  ipcMain.handle("library:video-cancel", (_event, id) => library.videoCancel(id));
  ipcMain.handle("library:templates-list", () => library.listTemplates());
  ipcMain.handle("library:template-save", (_event, template) => library.saveTemplate(template));
  ipcMain.handle("library:template-rename", (_event, id, name) => library.renameTemplate(id, name));
  ipcMain.handle("library:template-delete", (_event, id) => library.deleteTemplate(id));
}

module.exports = { register, createLibrary, encodeArgs, checkSpec };
