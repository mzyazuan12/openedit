"use strict";
// Electron entry: window, oe-media:// protocol, menu and IPC wiring.

const path = require("node:path");
const os = require("node:os");
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require("electron");
const { registerScheme, handleScheme, fileUrl } = require("./protocol");
const { createMedia } = require("./media");
const { createProjects } = require("./projects");
const { createExporter } = require("./export");
const { VIDEO_FORMATS, AUDIO_FORMATS } = require("./export-args");
const { createAi, registerAiIpc } = require("./ai");
const { ffmpegPath, ffprobePath } = require("./bins");
const home = require("./features/home");

const DEV = process.env.OPENEDIT_DEV === "1";
const DEV_URL = "http://localhost:5199";
const ROOT = path.join(__dirname, "..", "..");
const INDEX_HTML = path.join(ROOT, "dist", "renderer", "index.html");
const PRELOAD = path.join(__dirname, "preload.js");

registerScheme(protocol); // must run before "ready"
home.applyStartupFlags(app); // hardware decoding on or off, from Settings

let mainWindow = null;
let quitRequested = false;
let media;
let projects;
let exporter;
let ai;

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function loadRenderer(win, hash = "") {
  if (DEV) return win.loadURL(hash ? `${DEV_URL}/#${hash}` : DEV_URL);
  return win.loadFile(INDEX_HTML, hash ? { hash } : undefined);
}

function webPreferences(extra = {}) {
  return { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, ...extra };
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1268,
    minHeight: 650,
    backgroundColor: "#1c1c1c",
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 10, y: 11 },
    show: false,
    title: "Openedit",
    webPreferences: webPreferences(),
  });
  mainWindow.once("ready-to-show", () => mainWindow && mainWindow.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
    // Hidden export windows would otherwise keep the app alive on Windows/Linux.
    if (process.platform !== "darwin") app.quit();
  });
  saveBeforeClosing(mainWindow);
  loadRenderer(mainWindow).catch((e) => console.error("[openedit] failed to load renderer:", e.message));
  return mainWindow;
}

// Holds a closing window open until the editor has written its last edits.
function saveBeforeClosing(win) {
  let saved = false;
  win.on("close", (event) => {
    if (saved || win.webContents.isCrashed()) return;
    event.preventDefault();
    if (win.saving) return;
    win.saving = true;
    const finish = () => {
      if (saved) return;
      saved = true;
      clearTimeout(timer);
      if (quitRequested) app.quit();
      else if (!win.isDestroyed()) win.close();
    };
    // A page that stopped answering must not keep the app open for ever.
    const timer = setTimeout(finish, 5000);
    ipcMain.once("app:flushed", finish);
    win.webContents.send("app:flush");
  });
}

function openExportWindow(jobId, options) {
  const win = new BrowserWindow({
    show: false,
    width: Math.min(options.width || 1280, 1920),
    height: Math.min(options.height || 720, 1920),
    backgroundColor: "#000000",
    webPreferences: webPreferences({ backgroundThrottling: false }),
  });
  win.on("closed", () => exporter.windowGone(jobId));
  win.webContents.on("render-process-gone", (_e, details) => exporter.fail(jobId, `Export renderer stopped (${details.reason})`));
  win.webContents.on("did-fail-load", (_e, code, description) => exporter.fail(jobId, `Export window failed to load: ${description} (${code})`));
  loadRenderer(win, `/export/${jobId}`).catch(() => {});
  return {
    close() {
      if (!win.isDestroyed()) win.destroy();
    },
  };
}

function senderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow || undefined;
}

async function chooseExportPath(event, { defaultPath, format = "mp4", name } = {}) {
  const fmt = String(format).toLowerCase() === "m4a" ? "aac" : String(format).toLowerCase();
  const ext = ((VIDEO_FORMATS[fmt] || AUDIO_FORMATS[fmt] || VIDEO_FORMATS.mp4).ext).slice(1);
  const base = defaultPath || path.join(app.getPath("videos"), `${(name || "Openedit export").replace(/[\\/:*?"<>|]/g, "-")}.${ext}`);
  const result = await dialog.showSaveDialog(senderWindow(event), {
    title: "Export",
    defaultPath: base,
    filters: [{ name: fmt.toUpperCase(), extensions: [ext] }],
    properties: ["createDirectory", "showOverwriteConfirmation"],
  });
  return result.canceled || !result.filePath ? null : result.filePath;
}

function appPaths() {
  const userData = app.getPath("userData");
  return {
    userData,
    cache: home.cacheDir(app),
    projects: projects.root,
    temp: app.getPath("temp"),
    home: os.homedir(),
    videos: app.getPath("videos"),
    desktop: app.getPath("desktop"),
    downloads: app.getPath("downloads"),
    documents: app.getPath("documents"),
  };
}

function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, (_event, ...args) => fn(...args));

  ipcMain.handle("media:import", (event) => media.import(senderWindow(event)));
  handle("media:probe", (p) => media.probe(p));
  handle("media:thumbnails", (p, o) => media.thumbnails(p, o));
  handle("media:waveform", (p, o) => media.waveform(p, o));
  handle("media:proxy", (p) => media.proxy(p));
  handle("media:file-url", (p) => fileUrl(p));

  handle("project:list", () => projects.list());
  handle("project:load", (id) => projects.load(id));
  handle("project:save", (project, options) => projects.save(project, options));
  handle("project:delete", (id) => projects.delete(id));
  handle("project:duplicate", (id) => projects.duplicate(id));
  handle("project:rename", (id, name) => projects.rename(id, name));

  handle("export:start", (options) => exporter.start({ ...options, software: !home.readSettingsSync(app).hardwareEncode }));
  handle("export:job", (jobId) => exporter.job(jobId));
  handle("export:frame", (jobId, rgba) => exporter.frame(jobId, rgba));
  handle("export:audio", (jobId, pcm, sampleRate, channels) => exporter.audio(jobId, pcm, sampleRate, channels));
  handle("export:finish", (jobId) => exporter.finish(jobId));
  handle("export:cancel", (jobId) => exporter.cancel(jobId));
  handle("export:fail", (jobId, message) => exporter.fail(jobId, message));
  ipcMain.handle("export:choose-path", (event, options) => chooseExportPath(event, options || {}));

  registerAiIpc(ipcMain, ai);

  const ctx = { ffmpegPath, ffprobePath, app, BrowserWindow };
  home.register(ipcMain, ctx);
  for (const name of ["text", "audio", "video-tools", "export", "library"]) require(`./features/${name}`).register(ipcMain, ctx);

  handle("app:paths", () => appPaths());
  handle("app:reveal", (p) => {
    if (typeof p === "string" && path.isAbsolute(p)) shell.showItemInFolder(p);
    return true;
  });
}

// Undo/redo go to text fields when one is focused, otherwise to the editor.
async function editCommand(win, command) {
  const wc = win && win.webContents;
  if (!wc) return;
  const editing = await wc
    .executeJavaScript(
      "(() => { const el = document.activeElement; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); })()",
      true
    )
    .catch(() => false);
  if (editing) wc[command]();
  else wc.send(`menu:${command}`);
}

function buildMenu() {
  const mac = process.platform === "darwin";
  const send = (name) => (_item, win) => {
    const target = win || mainWindow;
    if (target && !target.isDestroyed()) target.webContents.send(`menu:${name}`);
  };
  const template = [
    ...(mac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Project", accelerator: "CmdOrCtrl+N", click: send("new-project") },
        { label: "Open…", accelerator: "CmdOrCtrl+O", click: send("open") },
        { type: "separator" },
        { label: "Import Media…", accelerator: "CmdOrCtrl+I", click: send("import") },
        { label: "Export…", accelerator: "CmdOrCtrl+E", click: send("export") },
        { type: "separator" },
        { label: "Save", accelerator: "CmdOrCtrl+S", click: send("save") },
        { type: "separator" },
        { label: "Settings…", accelerator: "CmdOrCtrl+,", click: send("settings") },
        { label: "Back to Home Page", accelerator: "CmdOrCtrl+Alt+Q", click: send("home") },
        { type: "separator" },
        mac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { label: "Undo", accelerator: "CmdOrCtrl+Z", click: (_i, win) => editCommand(win, "undo") },
        { label: "Redo", accelerator: mac ? "Shift+Cmd+Z" : "Ctrl+Y", click: (_i, win) => editCommand(win, "redo") },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "delete" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Layout",
      submenu: ["Default", "Media", "Attributes", "Vertical"].map((label) => ({ label, click: send(`layout-${label.toLowerCase()}`) })),
    },
    { role: "viewMenu" },
    { role: "windowMenu" },
    {
      label: "Help",
      role: "help",
      submenu: [
        { label: "Shortcuts", click: send("shortcuts") },
        { label: "Openedit on GitHub", click: () => shell.openExternal("https://github.com/mzyazuan12/openedit") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function hardenWebContents() {
  app.on("web-contents-created", (_e, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      const allowed = DEV ? url.startsWith(DEV_URL) : url.startsWith("file://");
      if (!allowed) event.preventDefault();
    });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  hardenWebContents();

  app.whenReady().then(() => {
    handleScheme(protocol);
    const userData = app.getPath("userData");
    media = createMedia({ cacheDir: home.cacheDir(app), dialog, emit: broadcast });
    projects = createProjects({ root: home.projectsRoot(app), trashItem: (p) => shell.trashItem(p) });
    exporter = createExporter({ openWindow: openExportWindow, emit: broadcast, tmpRoot: app.getPath("temp") });
    ai = createAi({ userData, emit: broadcast });
    registerIpc();
    buildMenu();
    createMainWindow();

    app.on("activate", () => {
      if (!mainWindow) createMainWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    if (ai) ai.dispose();
  });

  let quitting = false;
  app.on("before-quit", (event) => {
    quitRequested = true;
    if (quitting || !exporter || !exporter.jobs.size) return;
    event.preventDefault();
    quitting = true;
    exporter.cancelAll().finally(() => app.quit());
  });
}
