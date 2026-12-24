// "Save as template" and "Use template" (fill the slots, edit the texts).

import { useEffect, useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { bridge, mediaUrl } from "../bridge.js";
import { US } from "../../engine/project.js";
import { applyTemplate, makeTemplate, replaceableClips } from "../../engine/templates/index.js";
import { pathForFile, templateStore } from "./api.js";
import { Button, Dialog } from "./ui.jsx";

const seconds = (us) => `${(us / US).toFixed(1)} s`;
const toast = (message) => useEditor.getState().showToast(message);

export function SaveTemplateDialog({ onClose }) {
  const project = useEditor((s) => s.project);
  const range = useEditor((s) => s.range);
  const clips = useMemo(() => replaceableClips(project), [project]);
  const complete = range && range.start != null && range.end != null && range.end > range.start;
  const [name, setName] = useState(project.name);
  const [useRange, setUseRange] = useState(Boolean(complete));
  const [fixed, setFixed] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const toggle = (id) => setFixed((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const save = async () => {
    setSaving(true);
    try {
      const template = makeTemplate(project, {
        name,
        range: useRange && complete ? range : null,
        slots: clips.map((c) => c.segment.id).filter((id) => !fixed.has(id)),
        thumbnail: window.__openeditSnapshot ? window.__openeditSnapshot() : null,
      });
      if (!template.duration) throw new Error("There is nothing on the timeline to save.");
      await templateStore.save(template);
      toast(`Saved template "${template.name}".`);
      onClose();
    } catch (error) {
      toast(error.message);
      setSaving(false);
    }
  };
  return (
    <Dialog title="Save as template" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button primary disabled={saving || !name.trim()} onClick={save}>{saving ? "Saving…" : "Save"}</Button></>}>
      <div className="lib-field"><span>Name</span><input className="lib-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && save()} /></div>
      {complete && <label className="lib-check"><input type="checkbox" checked={useRange} onChange={(e) => setUseRange(e.target.checked)} />Only the selected range ({seconds(range.end - range.start)})</label>}
      <div>Replaceable clips</div>
      {!clips.length && <div className="lib-note">There are no imported videos or photos, so this template will only have editable text.</div>}
      {clips.map(({ segment, material }, i) => (
        <label key={segment.id} className="lib-check">
          <input type="checkbox" checked={!fixed.has(segment.id)} onChange={() => toggle(segment.id)} />
          {i + 1}. {material.name} ({seconds(segment.duration)})
        </label>
      ))}
      <div className="lib-note">Unchecked clips, music and titles are copied into the template.</div>
    </Dialog>
  );
}

const MEDIA_FIELDS = ["kind", "name", "path", "url", "duration", "width", "height", "fps", "hasAudio", "rotation", "size", "needsProxy"];
const asFill = (file) => Object.fromEntries(MEDIA_FIELDS.filter((k) => file[k] != null).map((k) => [k, file[k]]));
const usable = (file) => file && !file.error && (file.kind === "video" || file.kind === "image");

function emptySlotPicture(template, slot) {
  const { width, height } = template.project.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#2b2b31";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#8a8a93";
  ctx.font = `600 ${Math.round(Math.min(width, height) * 0.08)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(slot.label, width / 2, height / 2);
  const url = canvas.toDataURL("image/png");
  return { kind: "image", name: slot.label, url, path: url, width, height };
}

export function UseTemplateDialog({ template, onClose }) {
  const [fills, setFills] = useState({});
  const [texts, setTexts] = useState({});
  const [over, setOver] = useState(null);
  const [busy, setBusy] = useState(false);
  const editor = useEditor((s) => s.screen) === "editor";
  const materials = useEditor((s) => s.project.materials);
  const imported = editor ? Object.values(materials).filter((m) => m.imported && !m.generated && !m.placeholder && (m.kind === "video" || m.kind === "image")) : [];

  // Puts files into `slotId`, then any further ones into the empty slots.
  const fill = (slotId, files) => {
    const list = files.filter(usable);
    if (!list.length) return toast("Choose a video or a photo.");
    return setFills((old) => {
      const next = { ...old };
      const order = [slotId, ...template.slots.map((s) => s.id).filter((id) => id !== slotId && !next[id])];
      list.slice(0, order.length).forEach((file, i) => { next[order[i]] = asFill(file); });
      return next;
    });
  };
  const choose = async (slotId) => {
    try {
      const files = await bridge.media.import();
      if (files?.length) fill(slotId, files);
    } catch (error) {
      toast(error.message);
    }
  };
  const drop = async (slotId, event) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(null);
    const paths = [...event.dataTransfer.files].map(pathForFile).filter(Boolean);
    const own = event.dataTransfer.getData("application/x-openedit");
    if (paths.length) {
      const files = await Promise.all(paths.map((p) => bridge.media.probe(p).then((f) => ({ name: p.split("/").pop(), ...f, path: p })).catch(() => null)));
      return fill(slotId, files);
    }
    const material = own && materials[JSON.parse(own).materialId];
    return material ? fill(slotId, [material]) : toast("Use Choose to pick a file.");
  };

  const create = async () => {
    setBusy(true);
    try {
      const project = applyTemplate(template, { fills, texts, placeholder: (slot) => emptySlotPicture(template, slot) });
      if (editor) await useEditor.getState().saveNow();
      await bridge.project.save(project, { coverDataUrl: template.thumbnail });
      await useEditor.getState().openProject(project.id);
      for (const material of Object.values(project.materials)) if (material.path && !material.path.startsWith("data:")) useEditor.getState().loadMediaInfo(material);
      onClose();
    } catch (error) {
      toast(error.message);
      setBusy(false);
    }
  };

  const empty = template.slots.filter((s) => !fills[s.id]).length;
  return (
    <Dialog title={`Use template: ${template.name}`} width={460} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button primary disabled={busy} onClick={create}>{busy ? "Creating…" : "Create project"}</Button></>}>
      {template.slots.map((slot) => {
        const media = fills[slot.id];
        return (
          <div key={slot.id} className={`lib-slot ${over === slot.id ? "over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(slot.id); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(slot.id, e)}>
            <div className="pic">
              {!media && "Empty"}
              {media?.kind === "image" && <img src={mediaUrl(media)} alt="" />}
              {media?.kind === "video" && <video src={mediaUrl(media)} muted preload="metadata" />}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="lib-name">{media ? media.name : slot.label}</div>
              <small>
                {seconds(slot.seconds * US)}
                {media?.duration && media.duration < slot.seconds * US ? " · shorter than the slot, will play slower" : ""}
              </small>
              {imported.length > 0 && (
                <select className="lib-input" value="" aria-label={`${slot.label}: from this project`} onChange={(e) => materials[e.target.value] && fill(slot.id, [materials[e.target.value]])}>
                  <option value="">From this project…</option>
                  {imported.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
            </div>
            <Button onClick={() => choose(slot.id)}>{media ? "Replace" : "Choose"}</Button>
          </div>
        );
      })}
      {template.texts.length > 0 && <div>Text</div>}
      {template.texts.map((text) => (
        <div key={text.key} className="lib-field">
          <span>{text.label}</span>
          <textarea rows={1} value={texts[text.key] ?? text.value} onChange={(e) => setTexts({ ...texts, [text.key]: e.target.value })} />
        </div>
      ))}
      {empty > 0 && <div className="lib-note">{empty} empty {empty === 1 ? "slot gets a placeholder card" : "slots get placeholder cards"} that you can replace later.</div>}
    </Dialog>
  );
}

export function useTemplates() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => templateStore.list().then((next) => live && setList(next), (error) => { toast(error.message); if (live) setList([]); });
    load();
    const stop = templateStore.subscribe(load);
    return () => { live = false; stop(); };
  }, []);
  return list;
}
