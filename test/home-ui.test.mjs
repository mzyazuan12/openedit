import test from "node:test";
import assert from "node:assert/strict";
import { visibleProjects, visibleFolders, folderPath, formatSize, formatDuration, formatDate, middleElide, folderCount, rectsTouch } from "../src/renderer/home/listing.js";
import { normalizeSettings, imageDurationUs, autosaveDelayMs, previewQuality, DEFAULT_SETTINGS } from "../src/renderer/settings/defaults.js";
import { translateKey, applyKeymapToGroups } from "../src/renderer/settings/keymap.js";

const projects = [
  { id: "a", name: "Clip 10", createdAt: 1, updatedAt: 9, width: 1920, height: 1080, folderId: null },
  { id: "b", name: "Clip 2", createdAt: 2, updatedAt: 5, width: 1080, height: 1920, folderId: null, importedFrom: "capcut" },
  { id: "c", name: "Inside", createdAt: 3, updatedAt: 7, width: 1080, height: 1080, folderId: "f1" },
];
const folders = [{ id: "f1", name: "Trips", parentId: null }, { id: "f2", name: "Old", parentId: "f1" }];
const ids = (list) => list.map((x) => x.id).join("");

test("sorting, filtering, search and folders", () => {
  assert.equal(ids(visibleProjects(projects)), "ab");
  assert.equal(ids(visibleProjects(projects, { sort: "created" })), "ba");
  assert.equal(ids(visibleProjects(projects, { sort: "name" })), "ba"); // 2 before 10
  assert.equal(ids(visibleProjects(projects, { sort: "name", reversed: true })), "ab");
  assert.equal(ids(visibleProjects(projects, { filter: "portrait" })), "b");
  assert.equal(ids(visibleProjects(projects, { filter: "capcut" })), "b");
  assert.equal(ids(visibleProjects(projects, { folderId: "f1", filter: "square" })), "c");
  assert.equal(ids(visibleProjects(projects, { query: "insi" })), "c"); // search crosses folders
  assert.equal(ids(visibleFolders(folders)), "f1");
  assert.equal(ids(visibleFolders(folders, { folderId: "f1" })), "f2");
  assert.equal(ids(visibleFolders(folders, { filter: "portrait" })), "");
  assert.deepEqual(folderPath(folders, "f2").map((f) => f.name), ["Trips", "Old"]);
  assert.equal(folderCount(folders[0], projects, folders), 2);
});

test("formatting", () => {
  assert.equal(formatSize(0), "0K");
  assert.equal(formatSize(2048), "2K");
  assert.equal(formatSize(12.5 * 1024 ** 2), "12.5M");
  assert.equal(formatSize(3 * 1024 ** 3), "3.0G");
  assert.equal(formatDuration(65_000_000), "01:05");
  assert.equal(formatDuration(3_725_000_000), "01:02:05");
  const now = new Date(2026, 5, 1).getTime();
  assert.equal(formatDate(new Date(2026, 0, 9).getTime(), now), "01/09");
  assert.equal(formatDate(new Date(2025, 11, 31).getTime(), now), "2025/12/31");
  assert.equal(middleElide("abcdefghijklmnop", 7), "abc…nop");
  assert.equal(rectsTouch({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 9, top: 9, right: 20, bottom: 20 }), true);
  assert.equal(rectsTouch({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 11, top: 0, right: 20, bottom: 10 }), false);
});

test("settings are validated and derived values follow", () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULT_SETTINGS });
  const s = normalizeSettings({ imageDurationSeconds: 500, largeStepFrames: 2.6, keymap: "vim", exportSound: "yes", junk: 1, defaultFps: 29.97 });
  assert.equal(s.imageDurationSeconds, 100);
  assert.equal(s.largeStepFrames, 3);
  assert.equal(s.keymap, "default");
  assert.equal(s.exportSound, true);
  assert.equal(s.junk, undefined);
  assert.equal(s.defaultFps, 29.97);
  assert.equal(imageDurationUs({}, 30), 5_000_000);
  assert.equal(imageDurationUs({ imageDurationUnit: "frames" }, 30), 5_000_000);
  assert.equal(imageDurationUs({ imageDurationUnit: "frames", imageDurationFrames: 25 }, 25), 1_000_000);
  assert.equal(autosaveDelayMs({ autosaveSeconds: 15 }), 15_000);
  assert.equal(previewQuality({ optimization: "deep" }), "quarter");
  assert.equal(previewQuality({}), "auto");
});

test("Final Cut keymap translates presses into the default keys", () => {
  const press = (key, mods = {}) => ({ key, code: mods.code || "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
  const to = (event) => {
    const out = translateKey(event, "fcpx");
    return out && [out.metaKey || out.ctrlKey ? "cmd" : "", out.shiftKey ? "shift" : "", out.altKey ? "alt" : "", out.key].filter(Boolean).join("+");
  };
  assert.equal(to(press("a")), "v");
  assert.equal(to(press("b")), "c");
  assert.equal(to(press("b", { metaKey: true })), "cmd+k");
  assert.equal(to(press("B", { metaKey: true, shiftKey: true })), "cmd+shift+k");
  assert.equal(to(press("]")), "a");
  assert.equal(to(press("[")), "shift+a");
  assert.equal(to(press("n")), "s");
  assert.equal(to(press("p")), "shift+backspace");
  assert.equal(to(press("`", { code: "Backquote" })), "cmd+l");
  assert.equal(to(press("s")), "shift+p");
  assert.equal(to(press("v")), "shift+e");
  assert.equal(translateKey(press("c", { metaKey: true, shiftKey: true }), "fcpx").code, "KeyC");
  assert.equal(to(press("c")), null);
  assert.equal(to(press("k", { metaKey: true })), null);
  assert.equal(to(press(" ")), " ");
  const same = press("v");
  assert.equal(translateKey(same, "default"), same);
  const groups = [["Editing", [["Split", "⌘K"], ["Delete", "⌫"]]]];
  assert.deepEqual(applyKeymapToGroups(groups, "fcpx")[0][1], [["Split", "⌘B"], ["Delete", "⌫"]]);
  assert.equal(applyKeymapToGroups(groups, "default"), groups);
});
