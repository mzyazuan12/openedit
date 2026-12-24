// Interaction check of the colour, mask, key and retouch panels with real
// mouse input, in a hidden window (not the app).
//
//   npx electron test/color-ui-check.cjs [screenshot-dir]

const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const out = process.argv.find((a, i) => i > 1 && !a.startsWith("-") && !a.endsWith(".cjs")) || fs.mkdtempSync(path.join(os.tmpdir(), "openedit-ui-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function build() {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "openedit-ui-build-"));
  const config = path.join(dist, "vite.config.mjs");
  const vite = await import("vite");
  const react = (await import("@vitejs/plugin-react")).default;
  fs.rmSync(config, { force: true });
  await vite.build({ configFile: false, logLevel: "error", root: path.join(__dirname, "color-ui"), base: "./", plugins: [react()], build: { outDir: dist, emptyOutDir: true, target: "chrome140", modulePreload: false } });
  return dist;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const dist = await build();
  const win = new BrowserWindow({ show: false, width: 1052, height: 900, useContentSize: true, webPreferences: { backgroundThrottling: false, webSecurity: false, offscreen: true } });
  const wc = win.webContents;
  wc.on("console-message", (event) => { if (event.level === "error" || event.level === "warning") console.log("page:", String(event.message).slice(0, 600)); });
  await win.loadFile(path.join(dist, "index.html"));
  await sleep(1200);
  const js = (code) => wc.executeJavaScript(code).catch((e) => { throw new Error(`${e.message}\n in: ${code.slice(0, 300)}`); });
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: Boolean(ok), info });
  const shot = async (name) => {
    await sleep(250);
    fs.writeFileSync(path.join(out, `${name}.png`), (await wc.capturePage()).toPNG());
  };
  const rectOf = (selector, index = 0) => js(`(() => { const n = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!n) return null; n.scrollIntoView({ block: "nearest" }); const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const mouse = async (type, x, y, extra = {}) => {
    wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1, ...extra });
    await sleep(30);
  };
  const click = async (x, y) => {
    await mouse("mouseDown", x, y);
    await mouse("mouseUp", x, y);
    await sleep(120);
  };
  const dragTo = async (x0, y0, x1, y1) => {
    await mouse("mouseDown", x0, y0);
    for (let i = 1; i <= 6; i += 1) await mouse("mouseMove", x0 + ((x1 - x0) * i) / 6, y0 + ((y1 - y0) * i) / 6, { modifiers: ["leftbuttondown"] });
    await mouse("mouseUp", x1, y1);
    await sleep(150);
  };
  const clickOn = async (selector, index = 0, fx = 0.5, fy = 0.5) => {
    const r = await rectOf(selector, index);
    if (!r) throw new Error(`missing ${selector} [${index}]`);
    await sleep(60);
    const again = await rectOf(selector, index);
    await click(again.x + again.w * fx, again.y + again.h * fy);
  };
  const clickText = async (selector, text) => {
    const index = await js(`[...document.querySelectorAll(${JSON.stringify(selector)})].findIndex((n) => n.textContent.trim() === ${JSON.stringify(text)})`);
    if (index < 0) throw new Error(`no ${selector} with text ${text}`);
    await clickOn(selector, index);
  };
  const seg = (i = 0) => js(`(() => { const s = window.h.useEditor.getState().project.tracks.flatMap((t) => t.segments).find((x) => x.id === window.h.ids[${i}]); return JSON.parse(JSON.stringify(s)); })()`);
  const show = async (name) => {
    await js(`window.h.show(${JSON.stringify(name)})`);
    await sleep(250);
    await js(`document.querySelector("#panel").scrollTop = 0`);
  };
  const pixel = (x, y) => js(`(() => { const c = document.querySelector(".player canvas"); const p = document.createElement("canvas"); p.width = p.height = 1; const g = p.getContext("2d"); g.drawImage(c, ${x} * c.width, ${y} * c.height, 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; })()`);

  // ---- Adjust > Basic ----
  await shot("adjust-basic");
  const before = await pixel(0.5, 0.1);
  await clickOn(".clr-track", await js(`[...document.querySelectorAll(".clr-track")].findIndex((n) => n.getAttribute("aria-label") === "Exposure")`), 0.85);
  check("exposure slider writes", (await seg()).adjust.brightness > 40, (await seg()).adjust.brightness);
  check("exposure changes the picture", (await pixel(0.5, 0.1))[2] > before[2] + 5, [before, await pixel(0.5, 0.1)]);
  const keyIndex = await js(`[...document.querySelectorAll(".clr-slider")].findIndex((n) => n.querySelector("label").textContent === "Exposure")`);
  await clickOn(`.clr-slider .clr-kf-key`, await js(`[...document.querySelectorAll(".clr-slider")].slice(0, ${keyIndex}).filter((n) => n.querySelector(".clr-kf-key")).length`));
  check("keyframe added", (await seg()).keyframes["adjust.brightness"]?.length === 1, (await seg()).keyframes);
  await clickOn(`.clr-slider .clr-kf-key`, await js(`[...document.querySelectorAll(".clr-slider")].slice(0, ${keyIndex}).filter((n) => n.querySelector(".clr-kf-key")).length`));
  check("keyframe removed", !(await seg()).keyframes["adjust.brightness"]?.length, (await seg()).keyframes);
  for (const [title, key] of [["Auto adjust", "auto"], ["Color correction", "correct"]]) {
    await clickOn(`.clr-check[title="${title}"]`);
    await sleep(600);
    check(`${title} measures the clip`, (await seg()).adjust[key]?.on, (await seg()).adjust[key]);
  }
  await clickOn(`.clr-check[title="Color match"]`);
  await sleep(900);
  check("color match measures both clips", (await seg()).adjust.match?.target?.mean?.length === 3, (await seg()).adjust.match && Object.keys((await seg()).adjust.match));
  await shot("adjust-groups");
  await clickText(".clr-group-title", "Adjust");
  await clickText(".clr-bottom .clr-btn", "Apply to all");
  check("apply to all", (await seg(1)).adjust.brightness > 40);
  await js(`window.h.useEditor.getState().update(window.h.ids[0], { adjust: { brightness: 0, auto: { on: false }, correct: { on: false }, match: { on: false } } })`);

  // ---- HSL ----
  await clickText(".clr-seg button", "HSL");
  await clickOn(".clr-track", 1, 0.02);
  check("HSL red saturation", (await seg()).adjust.hsl?.red?.s < -90, (await seg()).adjust.hsl);
  await clickOn(".clr-swatch.pick");
  await click(20 + 640 * 0.72, 60 + 360 * 0.5);
  check("HSL picks a colour from the player", /^#[0-9a-f]{6}$/.test((await seg()).adjust.hsl?.picks?.[0]?.color || ""), (await seg()).adjust.hsl?.picks);
  await shot("adjust-hsl");

  // ---- Curves ----
  await clickText(".clr-seg button", "Curves");
  const graph = await rectOf(".clr-graph", 0);
  await dragTo(graph.x + graph.w * 0.5, graph.y + graph.h * 0.5, graph.x + graph.w * 0.45, graph.y + graph.h * 0.3);
  const curve = (await seg()).adjust.curves?.all;
  check("curve drag adds an anchor", curve?.length === 14 && curve[7] > 0.6, curve);
  await shot("adjust-curves");

  // ---- Wheels ----
  await clickText(".clr-seg button", "Color wheel");
  const disc = await rectOf("svg.clr-disc", 0);
  await dragTo(disc.x + disc.w * 0.5, disc.y + disc.h * 0.5, disc.x + disc.w * 0.66, disc.y + disc.h * 0.5);
  const lift = (await seg()).adjust.wheels?.primary?.lift;
  check("wheel puck tints towards red", lift?.r > 0.2 && lift.g < 0, lift);
  await shot("adjust-wheels");
  await clickOn(".clr-group-h .clr-icon[title='Reset']");

  // ---- Mask on the player ----
  await show("mask");
  await clickText(".clr-shape", "Circle");
  check("circle mask set", (await seg()).mask?.id === "circle");
  await sleep(200);
  await dragTo(340, 240, 400, 270);
  const moved = (await seg()).mask.center;
  check("drag moves the mask", moved[0] > 0.55 && moved[1] > 0.55, moved);
  const feather = await rectOf(".clr-knob[title='Feather']");
  await dragTo(feather.x + 14, feather.y + 14, feather.x + 14, feather.y - 20);
  check("feather knob", (await seg()).mask.feather > 30, (await seg()).mask.feather);
  const grip = await rectOf(".clr-grip", 0);
  const width = (await seg()).mask.size[0];
  await dragTo(grip.x + 5, grip.y + 5, grip.x + 45, grip.y + 5);
  check("size grip", (await seg()).mask.size[0] > width + 0.05, [(await seg()).mask.size, width]);
  const rotate = await rectOf(".clr-knob[title='Rotate']");
  await dragTo(rotate.x + 14, rotate.y + 14, rotate.x - 60, rotate.y - 10);
  check("rotate knob", Math.abs((await seg()).mask.rotation) > 5, (await seg()).mask.rotation);
  await shot("mask-circle");
  await clickText(".clr-shape", "Heart");
  check("a new shape starts unfeathered", (await seg()).mask.feather === 0);
  await shot("mask-heart");
  await clickText(".clr-shape", "Pen");
  await sleep(200);
  for (const [x, y] of [[340, 130], [520, 320], [180, 320]]) await click(x, y);
  check("pen points added", (await seg()).mask.path.length === 18, (await seg()).mask.path.length);
  await click(340, 130);
  check("pen path closes", (await seg()).mask.closed === true);
  check("pen mask cuts the picture", (await pixel(0.05, 0.05))[0] + (await pixel(0.05, 0.05))[2] < 10, await pixel(0.05, 0.05));
  await shot("mask-pen");
  await clickText(".clr-shape", "Brush");
  await sleep(200);
  await dragTo(150, 240, 500, 240);
  check("brush stroke recorded", (await seg()).mask.strokes[0]?.pts.length >= 6, (await seg()).mask.strokes);
  await shot("mask-brush");
  await clickText(".clr-shape", "Text");
  await sleep(200);
  await shot("mask-text");
  await clickOn(`.clr-check[title="Mask"]`);
  check("mask off", (await seg()).mask === null);

  // ---- Chroma key ----
  await js(`window.h.useEditor.setState({ selection: [window.h.ids[1]], time: 6e6 })`);
  await show("cutout");
  await sleep(500);
  await clickOn(`.clr-check[title="Chroma key"]`);
  await clickOn(".clr-icon[title='Color picker']");
  await click(60, 90);
  const chroma = (await seg(1)).chroma;
  check("chroma eyedropper picks the green", chroma?.intensity > 0 && parseInt(chroma.color.slice(3, 5), 16) > 150, chroma);
  await sleep(300);
  check("chroma key removes the green", (await pixel(0.05, 0.05))[1] < 30, await pixel(0.05, 0.05));
  await shot("cutout-chroma");

  // ---- Retouch and video groups ----
  await js(`window.h.useEditor.setState({ selection: [window.h.ids[0]], time: 1e6 })`);
  await show("retouch");
  await clickOn(".clr-track", 0, 0.8);
  check("retouch smooth", (await seg()).retouch?.smooth > 60, (await seg()).retouch);
  await shot("retouch");
  await show("video");
  await clickOn(`.clr-check[title="Motion blur"]`);
  check("motion blur on", (await seg()).motionBlur?.on === true);
  await clickOn(`.clr-check[title="Canvas"]`);
  check("canvas blur on", (await seg()).background?.type === "blur", (await seg()).background);
  await shot("video-groups");

  check("no page errors", (await js("window.h.errors.length")) === 0, await js("window.h.errors.slice(0, 5)"));
  fs.rmSync(dist, { recursive: true, force: true });
  const failures = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ ok: !failures.length, tests: results.length, failures, screenshots: out }, null, 2));
  return failures.length ? 1 : 0;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await main();
  } catch (error) {
    console.error(String(error && error.stack || error));
  }
  app.exit(code);
});
