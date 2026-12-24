// Card pictures for effects, filters and transitions: each is the real shader
// drawn over a small sample picture, one at a time on a shared canvas.

import { Player } from "../../engine/playback.js";
import { createMaterial, createProject, US } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { getAnimation, registry } from "../registry.js";

const SIZE = 172;
const stills = new Map(); // key → ImageBitmap
let player = null;
let pictures = null;
let queue = Promise.resolve();

// An original scene: sky, sun, hills and a standing figure.
function scene(sky, land, sun) {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const c = canvas.getContext("2d");
  const g = c.createLinearGradient(0, 0, 0, SIZE);
  sky.forEach((color, i) => g.addColorStop(i / (sky.length - 1), color));
  c.fillStyle = g;
  c.fillRect(0, 0, SIZE, SIZE);
  c.fillStyle = sun;
  c.beginPath();
  c.arc(118, 58, 19, 0, 7);
  c.fill();
  land.forEach((color, i) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, SIZE);
    for (let x = 0; x <= SIZE; x += 4) c.lineTo(x, 92 + i * 24 + Math.sin(x / (30 - i * 5) + i * 2) * (15 - i * 3));
    c.lineTo(SIZE, SIZE);
    c.fill();
  });
  c.fillStyle = "#f0c9a8";
  c.beginPath();
  c.arc(62, 88, 10, 0, 7);
  c.fill();
  c.fillStyle = "#d9483b";
  c.beginPath();
  c.roundRect(49, 99, 26, 40, 9);
  c.fill();
  c.fillStyle = "#26324d";
  c.fillRect(52, 136, 8, 26);
  c.fillRect(64, 136, 8, 26);
  return canvas.toDataURL("image/png");
}

function setup() {
  if (player) return;
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  player = new Player(canvas, { registry, urlFor: (m) => m.url, getAnimation, preserveDrawingBuffer: true, audio: false });
  pictures = [
    scene(["#6fb7e8", "#f6d9b0"], ["#5f8f7a", "#3f6f5c", "#28493f"], "#fff3c9"),
    scene(["#33356b", "#e8806a"], ["#6b4a78", "#47315c", "#2a1d3d"], "#ffd08a"),
  ].map((url, i) => createMaterial("image", { name: `sample ${i}`, url, path: `sample:${i}`, width: SIZE, height: SIZE }));
}

function projectFor(category, effect) {
  let project = createProject({ name: "preview", ratio: "1:1" });
  project = { ...project, canvas: { ...project.canvas, width: SIZE, height: SIZE } };
  const add = (material, options) => {
    const result = ops.addClip(ops.addMaterial(project, material), material.id, options);
    project = result.project;
    return result.segmentId;
  };
  const first = add(pictures[0], { duration: 2 * US });
  if (category === "transition") {
    add(pictures[1], { duration: 2 * US });
    return ops.updateSegment(project, first, { transition: { id: effect.id, duration: US } });
  }
  if (category === "filter") return ops.updateSegment(project, first, { filter: { id: effect.id, intensity: 100 } });
  add(createMaterial("effect", { name: effect.name, effectId: effect.id }), { at: 0, duration: 2 * US });
  return project;
}

// Draws `effect` at `progress` (0..1) into a card's canvas.
function draw(target, category, effect, progress) {
  const job = queue.then(async () => {
    setup();
    const project = projectFor(category, effect);
    player.project = project;
    player.compositor.resize(SIZE, SIZE);
    // Transitions run between 1 s and 2 s, where the two clips overlap.
    await player.renderExact(Math.round((category === "transition" ? 1 + progress : progress * 1.9) * US));
    target.getContext("2d").drawImage(player.compositor.gl.canvas, 0, 0, target.width, target.height);
  });
  queue = job.catch(() => {});
  return job;
}

export async function drawStill(target, category, effect) {
  const key = `${category}:${effect.id}`;
  if (!stills.has(key)) {
    await draw(target, category, effect, category === "transition" ? 0.35 : 0.45);
    stills.set(key, await createImageBitmap(target));
  }
  target.getContext("2d").drawImage(stills.get(key), 0, 0, target.width, target.height);
}

// Plays the card until the returned function is called.
export function play(target, category, effect) {
  let live = true;
  const began = performance.now();
  const length = category === "transition" ? 1300 : 2000;
  (async () => {
    while (live) {
      await draw(target, category, effect, ((performance.now() - began) % length) / length).catch(() => { live = false; });
      await new Promise(requestAnimationFrame);
    }
  })();
  return () => {
    live = false;
    queue.then(() => drawStill(target, category, effect)).catch(() => {});
  };
}
