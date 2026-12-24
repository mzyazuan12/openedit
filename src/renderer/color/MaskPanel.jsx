// Mask tab (video "Mask") and the Mask sub-tab of Adjust. `target` "clip"
// masks the clip; "adjust" limits where the colour adjustment shows.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { setKey } from "../../engine/keyframes.js";
import { Group, Row, Slider, ValueBox, Combo, IconButton } from "./ui.jsx";
import { Icon, ShapeIcon } from "./icons.jsx";
import { MASK_SHAPES, DRAWN_MASKS, makeMask, getPath, setPath } from "./model.js";
import { editSegment, write, reset, useValue, segmentNow } from "./edit.js";
import { useOverlay, setOverlay } from "./overlayStore.js";
import { openFrames, mediaSegmentFor } from "./frames.js";
import { toGray, patchAt, findPatch } from "./tracker.js";

export function MaskPanel({ segment, material, target = "clip" }) {
  const project = useEditor((s) => s.project);
  const base = target === "adjust" ? "adjust.mask" : "mask";
  const onCanvas = material?.kind === "adjust";
  const size = onCanvas ? project.canvas : { width: (material?.width || 16) * (segment.crop?.w || 1), height: (material?.height || 9) * (segment.crop?.h || 1) };
  const mask = getPath(segment, base);
  const id = mask?.id || null;

  useEffect(() => {
    setOverlay({ mask: id ? { segmentId: segment.id, base, canvas: onCanvas } : null });
    return () => setOverlay({ mask: null });
  }, [segment.id, base, id, onCanvas]);

  const setMask = (next) =>
    editSegment(segment.id, (s) => {
      const keyframes = Object.fromEntries(Object.entries(s.keyframes || {}).filter(([path]) => !path.startsWith(`${base}.`)));
      return { ...setPath(s, base, next), keyframes };
    }, { label: "Mask" });

  return (
    <>
      <Group title="Mask" checked={Boolean(id)} onCheck={(on) => setMask(on ? makeMask("linear", size) : null)} collapsible={false}>
        <div className="clr-shapes">
          {MASK_SHAPES.map(([shape, label]) => (
            <button type="button" key={shape} className={`clr-shape ${id === shape ? "on" : ""}`} onClick={() => id !== shape && setMask(makeMask(shape, size, mask))}>
              <span><ShapeIcon id={shape} /></span>
              {label}
            </button>
          ))}
        </div>
      </Group>
      {id && <MaskSettings segment={segment} base={base} size={size} mask={mask} setMask={setMask} />}
      {id && !DRAWN_MASKS.has(id) && !onCanvas && material?.kind === "video" && <TrackMask segment={segment} base={base} />}
    </>
  );
}

function MaskSettings({ segment, base, size, mask, setMask }) {
  const id = mask.id;
  const center = useValue(segment, `${base}.center`, [0.5, 0.5]);
  const dims = useValue(segment, `${base}.size`, [0.5, 0.5]);
  const rotation = useValue(segment, `${base}.rotation`);
  const feather = useValue(segment, `${base}.feather`);
  const invert = Boolean(getPath(segment, `${base}.invert`));
  const radius = useValue(segment, `${base}.params.radius`);
  const expansion = useValue(segment, `${base}.expansion`);
  const zoom = useValue(segment, `${base}.zoom`, 100);
  const set = (key, value) => write(segment.id, { [`${base}.${key}`]: value }, `${base}.${key}`);
  const keys = (...names) => ({ segment, paths: names.map((n) => `${base}.${n}`) });
  const lock = Boolean(mask.ratioLock);
  const setSize = (axis, px) => {
    const next = [...dims];
    const fraction = px / (axis ? size.height : size.width);
    if (lock && dims[axis] > 0) {
      const k = fraction / dims[axis];
      next[0] = dims[0] * k;
      next[1] = dims[1] * k;
    } else next[axis] = fraction;
    set("size", next);
  };
  const all = ["center", "size", "rotation", "feather", ...(id === "rectangle" ? ["params.radius"] : []), ...(id === "pen" || id === "brush" ? ["expansion"] : []), ...(id === "text" ? ["zoom"] : [])];

  return (
    <Group
      title="Mask settings"
      keyframes={keys(...all)}
      onReset={() => {
        const fresh = makeMask(id, size);
        reset(segment.id, Object.fromEntries([...all, "invert"].map((n) => [`${base}.${n}`, getPath(fresh, n) ?? 0])));
      }}
      right={<button type="button" className={`clr-btn ${invert ? "primary" : ""}`} onClick={() => set("invert", !invert)}>Reverse</button>}
    >
      {id === "text" && <TextMaskFields mask={mask} set={set} />}
      {id === "brush" && <BrushFields mask={mask} set={set} />}
      {id === "pen" && (
        <Row label="Path">
          <span className="clr-note">{mask.closed ? "Drag points on the player. Double-click a point to remove it." : "Click on the player to add points; click the first point to close."}</span>
          <button type="button" className="clr-btn" onClick={() => setMask({ ...mask, path: [], closed: false })}>Clear</button>
        </Row>
      )}
      <Row label="Position" keyframes={keys("center")}>
        <ValueBox title="X" width={86} min={-9999} max={9999} value={Math.round((center[0] - 0.5) * size.width)} onChange={(v) => set("center", [v / size.width + 0.5, center[1]])} />
        <span style={{ width: 16 }} />
        <ValueBox title="Y" width={86} min={-9999} max={9999} value={Math.round((0.5 - center[1]) * size.height)} onChange={(v) => set("center", [center[0], 0.5 - v / size.height])} />
      </Row>
      <Row label="Rotation" keyframes={keys("rotation")}>
        <ValueBox width={86} min={-3600} max={3600} step={0.5} value={rotation} onChange={(v) => set("rotation", v)} />
        <Dial value={rotation} onChange={(v) => set("rotation", v)} />
      </Row>
      {id !== "linear" && id !== "text" && (
        <Row label="Size" keyframes={keys("size")}>
          <ValueBox title="Width" width={72} min={1} max={9999} value={Math.round(dims[0] * size.width)} onChange={(v) => setSize(0, v)} />
          <IconButton icon={lock ? "link" : "unlink"} title="Lock aspect ratio" on={lock} onClick={() => set("ratioLock", !lock)} />
          <ValueBox title="Height" width={72} min={0} max={9999} value={Math.round(dims[1] * size.height)} onChange={(v) => setSize(1, v)} />
        </Row>
      )}
      {id === "text" && <Slider label="Zoom" min={1} max={500} def={100} value={zoom} onChange={(v) => set("zoom", v)} keyframes={keys("zoom")} />}
      <Slider label="Feather" value={feather} onChange={(v) => set("feather", v)} keyframes={keys("feather")} />
      {id === "rectangle" && <Slider label="Round corners" value={radius} onChange={(v) => set("params.radius", v)} keyframes={keys("params.radius")} />}
      {(id === "pen" || id === "brush") && <Slider label="Expansion" min={-50} max={50} value={expansion} onChange={(v) => set("expansion", v)} keyframes={keys("expansion")} />}
    </Group>
  );
}

function Dial({ value, onChange }) {
  const turn = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const degrees = (Math.atan2(e.clientX - (box.left + box.width / 2), box.top + box.height / 2 - e.clientY) * 180) / Math.PI;
    onChange(Math.round(degrees * 2) / 2);
  };
  return (
    <div
      className="clr-dial"
      title="Rotate"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); turn(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && turn(e)}
    >
      <i style={{ transform: `rotate(${value}deg)` }} />
    </div>
  );
}

function TextMaskFields({ mask, set }) {
  const text = mask.text || {};
  const patch = (values) => set("text", { ...text, ...values });
  return (
    <>
      <textarea className="clr-textarea" aria-label="Mask text" value={text.content || ""} onChange={(e) => patch({ content: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      <Row label="Font">
        <Combo label="Font" value={text.font || "Helvetica Neue"} options={["Helvetica Neue", "Arial Black", "Avenir Next", "Georgia", "Times New Roman", "Courier New", "Impact", "Futura"]} onChange={(font) => patch({ font })} />
      </Row>
      <Row label="Spacing">
        <ValueBox title="Character spacing" min={-20} max={200} value={text.spacing || 0} onChange={(spacing) => patch({ spacing })} />
        <ValueBox title="Line spacing" min={-50} max={200} value={text.lineSpacing || 0} onChange={(lineSpacing) => patch({ lineSpacing })} />
      </Row>
      <Row label="Alignment">
        {[["left", "Left"], ["center", "Center"], ["right", "Right"]].map(([align, label]) => (
          <button type="button" key={align} className={`clr-btn ${(text.align || "center") === align ? "primary" : ""}`} onClick={() => patch({ align })}>{label}</button>
        ))}
      </Row>
      <Row label="Style">
        <button type="button" className={`clr-btn ${text.bold !== false ? "primary" : ""}`} onClick={() => patch({ bold: text.bold === false })}>Bold</button>
        <button type="button" className={`clr-btn ${text.italic ? "primary" : ""}`} onClick={() => patch({ italic: !text.italic })}>Italic</button>
      </Row>
    </>
  );
}

function BrushFields({ mask, set }) {
  const brush = useOverlay((s) => s.brush);
  const tool = (patch) => setOverlay({ brush: { ...brush, ...patch } });
  return (
    <>
      <div className="clr-tools">
        <button type="button" className={brush.erase ? "" : "on"} onClick={() => tool({ erase: false })}><Icon name="brush" />Brush</button>
        <span className="sep" />
        <button type="button" className={brush.erase ? "on" : ""} onClick={() => tool({ erase: true })}><Icon name="eraser" />Erase</button>
        <span className="clr-grow" />
        <button type="button" className="clr-btn" disabled={!mask.strokes?.length} onClick={() => set("strokes", [])}>Clear</button>
      </div>
      <Slider label="Brush size" min={1} max={100} def={30} value={brush.size} onChange={(size) => tool({ size })} />
    </>
  );
}

// ---------------------------------------------------------------- tracking

async function trackMask(segmentId, base, direction, signal, onProgress) {
  const now = segmentNow(segmentId);
  if (!now) return;
  const { segment, state } = now;
  const mask = getPath(segment, base);
  const source = mediaSegmentFor(state.project, segment, state.time);
  const frames = await openFrames(state.project, source, 240);
  const keys = new Map();
  try {
    const startLocal = now.local;
    const step = 100_000;
    const run = async (sign) => {
      let image = await frames.at(segment.start + startLocal);
      let gray = toGray(image.data, image.width, image.height);
      const startCenter = segment.keyframes?.[`${base}.center`]?.length ? keys.get(Math.round(startLocal)) || mask.center : mask.center;
      let x = startCenter[0] * image.width;
      let y = startCenter[1] * image.height;
      const tw = Math.max(8, Math.min(64, Math.round(mask.size[0] * image.width)));
      const th = Math.max(8, Math.min(64, Math.round(mask.size[1] * image.height)));
      const template = patchAt(gray, image.width, image.height, x, y, tw, th);
      keys.set(Math.round(startLocal), [...startCenter]);
      for (let local = startLocal + sign * step; local >= 0 && local <= segment.duration; local += sign * step) {
        if (signal.aborted) return;
        image = await frames.at(segment.start + local);
        gray = toGray(image.data, image.width, image.height);
        const found = findPatch(gray, image.width, image.height, template, tw, th, x, y, 14);
        if (found.score < 0.35) break;
        x = found.x;
        y = found.y;
        // Let the template follow slow changes of the subject.
        const fresh = patchAt(gray, image.width, image.height, x, y, tw, th);
        for (let i = 0; i < template.length; i += 1) template[i] = template[i] * 0.9 + fresh[i] * 0.1;
        keys.set(Math.round(local), [x / image.width, y / image.height]);
        onProgress(sign > 0 ? local / segment.duration : 1 - local / segment.duration);
      }
    };
    if (direction !== "backward") await run(1);
    if (direction !== "forward") await run(-1);
  } finally {
    frames.close();
  }
  if (keys.size < 2) throw new Error("The area under the mask could not be followed.");
  editSegment(segmentId, (s) => {
    let keyframes = s.keyframes;
    for (const [t, v] of keys) keyframes = setKey(keyframes, `${base}.center`, t, v);
    return { ...s, keyframes };
  }, { label: "Track mask" });
}

function TrackMask({ segment, base }) {
  const [direction, setDirection] = useState("both");
  const [job, setJob] = useState(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => () => job?.abort(), [job]);
  const start = async () => {
    const controller = new AbortController();
    setJob(controller);
    setProgress(0);
    try {
      await trackMask(segment.id, base, direction, controller.signal, setProgress);
    } catch (error) {
      useEditor.getState().showToast(error.message);
    }
    setJob((current) => (current === controller ? null : current));
  };
  return (
    <Group title="Track mask" collapsible={false}>
      <Row label="Direction">
        <Combo label="Direction" value={direction} onChange={setDirection} options={[{ value: "both", label: "Both" }, { value: "forward", label: "Forward" }, { value: "backward", label: "Backward" }]} />
        <button type="button" className="clr-btn" onClick={() => (job ? job.abort() : start())}>{job ? `${Math.round(progress * 100)}% Stop` : "Track"}</button>
      </Row>
    </Group>
  );
}

// Full tab wrapper for the video inspector.
export function MaskTab({ segment, material }) {
  const current = useEditor((s) => findSegment(s.project, segment.id)?.segment);
  if (!current) return null;
  return (
    <div className="clr-panel">
      <div className="clr-content" style={{ paddingTop: 8 }}>
        <MaskPanel segment={current} material={material} />
      </div>
    </div>
  );
}
