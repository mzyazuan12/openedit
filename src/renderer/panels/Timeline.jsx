import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { hub } from "../hub.js";
import { US, projectDuration, segmentEnd, findSegment, formatTimecode, frameDuration } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { sourceTimeAt } from "../../engine/resolve.js";

const LEFT = 84;          // time 0 sits this many px from the left (room for the cover)
const RULER = 26;
const HEIGHTS = { main: 64, video: 52, audio: 44, text: 28, sticker: 28, effect: 26, filter: 26, adjust: 26 };

function trackHeight(track) {
  return track.main ? HEIGHTS.main : HEIGHTS[track.kind] || 30;
}

function materialKindClass(material, track) {
  return material?.kind === "image" ? "image" : material?.kind || track.kind;
}

export function Timeline() {
  const s = useEditor();
  const { project, zoom, time, selection } = s;
  const scrollRef = useRef(null);
  const headRef = useRef(null);
  const [drag, setDrag] = useState(null);     // live clip drag preview
  const [snapX, setSnapX] = useState(null);
  const [skim, setSkim] = useState(null);
  const [dropY, setDropY] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const tool = s.tool;

  const duration = projectDuration(project);
  const width = Math.max(LEFT + ((duration + 30 * US) / US) * zoom, 800);

  const layout = useMemo(() => {
    let y = RULER + 10;
    return project.tracks.map((track) => {
      const h = trackHeight(track);
      const row = { track, top: y, height: h };
      y += h + 4;
      return row;
    });
  }, [project.tracks]);
  const contentHeight = (layout.at(-1)?.top || RULER) + (layout.at(-1)?.height || 0) + 60;

  const toX = (t) => LEFT + (t / US) * zoom;
  const toTime = (x) => Math.max(0, ((x - LEFT) / zoom) * US);
  const localX = (event) => event.clientX - scrollRef.current.getBoundingClientRect().left + scrollRef.current.scrollLeft;
  const localY = (event) => event.clientY - scrollRef.current.getBoundingClientRect().top + scrollRef.current.scrollTop;

  hub.fitTimeline = () => {
    const w = scrollRef.current?.clientWidth || 800;
    s.setZoom(Math.max(2, (w - LEFT - 40) / Math.max(1, duration / US)));
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  };

  // Keep the playhead in view while playing.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !s.playing) return;
    const x = toX(time);
    if (x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = x - 80;
  }, [time, s.playing]);

  // Track headers scroll with the tracks.
  const onScroll = () => {
    if (headRef.current) headRef.current.style.transform = `translateY(${-scrollRef.current.scrollTop}px)`;
  };

  const seekTo = (t) => {
    const at = Math.max(0, Math.min(duration, t));
    useEditor.setState({ time: Math.round(at) });
    hub.player?.seek(at);
  };

  const snapTo = (t, exclude, enabled = s.snapping) => {
    if (!enabled) return { t, snapped: null };
    const points = ops.snapPoints(project, { exclude, playhead: time });
    const out = ops.snap(t, points, (8 / zoom) * US);
    return { t: out, snapped: out !== t ? out : null };
  };

  // ------------------------------------------------------------- ruler/bg
  const onBackgroundDown = (event) => {
    if (event.button !== 0) return;
    const y = localY(event);
    if (y < RULER) {
      seekTo(toTime(localX(event)));
      const move = (e) => seekTo(toTime(localX(e)));
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }
    // Empty area: start a marquee selection, or seek on a simple click.
    const x0 = localX(event);
    const y0 = y;
    let moved = false;
    const move = (e) => {
      const x1 = localX(e);
      const y1 = localY(e);
      if (Math.abs(x1 - x0) + Math.abs(y1 - y0) > 4) moved = true;
      if (moved) setMarquee({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
    };
    const up = (e) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMarquee(null);
      if (!moved) {
        s.select([]);
        seekTo(toTime(localX(e)));
        return;
      }
      const x1 = localX(e);
      const y1 = localY(e);
      const t0 = toTime(Math.min(x0, x1));
      const t1 = toTime(Math.max(x0, x1));
      const ids = [];
      for (const row of layout) {
        if (row.top + row.height < Math.min(y0, y1) || row.top > Math.max(y0, y1)) continue;
        for (const seg of row.track.segments) if (seg.start < t1 && segmentEnd(seg) > t0) ids.push(seg.id);
      }
      s.select(ids);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ------------------------------------------------------------- clip drag
  const onClipDown = (event, row, seg) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (tool === "split" && !row.track.locked) {
      const at = toTime(localX(event));
      s.commit(ops.splitAt(project, at, [seg.id]), { label: "Split" });
      return;
    }
    const add = event.shiftKey || event.metaKey;
    if (!selection.includes(seg.id) || add) s.select(seg.id, { add });
    if (row.track.locked) return;
    const x0 = localX(event);
    const startTime = seg.start;
    let started = false;
    const move = (e) => {
      const dx = localX(e) - x0;
      if (!started && Math.abs(dx) < 4 && Math.abs(localY(e) - localY(event)) < 4) return;
      started = true;
      let t = Math.max(0, startTime + (dx / zoom) * US);
      // Snap either edge.
      const a = snapTo(t, [seg.id]);
      const b = snapTo(t + seg.duration, [seg.id]);
      let snapped = null;
      if (a.snapped != null) {
        t = a.t;
        snapped = a.t;
      } else if (b.snapped != null) {
        t = b.t - seg.duration;
        snapped = b.t;
      }
      setSnapX(snapped != null ? toX(snapped) : null);
      const y = localY(e);
      const over = layout.find((r) => y >= r.top && y < r.top + r.height);
      setDrag({ id: seg.id, start: t, trackId: over && over.track.kind === row.track.kind ? over.track.id : row.track.id, y });
      setDropY(over ? null : y);
    };
    const up = (e) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSnapX(null);
      setDropY(null);
      if (!started) {
        if (!add) s.select(seg.id);
        return;
      }
      setDrag((d) => {
        if (d) {
          const y = localY(e);
          const over = layout.find((r) => y >= r.top && y < r.top + r.height);
          let trackId = d.trackId;
          // Dragged into empty space: a new track of this kind.
          if (!over && row.track.kind !== "audio") trackId = "__new__";
          const material = project.materials[seg.materialId];
          let next;
          if (trackId === "__new__") {
            const removed = ops.deleteSegments(project, [seg.id]);
            const r = ops.addClip(removed, seg.materialId, { at: d.start, duration: seg.duration, overlay: true, fields: { ...seg, id: seg.id, start: d.start } });
            next = r.project;
            // addClip found a free track; force a fresh one if it reused another.
          } else if (over && over.track.main && row.track.main) {
            next = ops.moveSegment(project, seg.id, { start: d.start + seg.duration / 2, trackId: over.track.id });
          } else if (material && (material.kind === "video" || material.kind === "image") && over?.track.main && !row.track.main) {
            next = ops.moveSegment(project, seg.id, { start: d.start + seg.duration / 2, trackId: over.track.id });
          } else {
            next = ops.moveSegment(project, seg.id, { start: d.start, trackId });
          }
          s.commit(next, { label: "Move" });
        }
        return null;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onEdgeDown = (event, row, seg, edge) => {
    event.stopPropagation();
    if (row.track.locked) return;
    s.select(seg.id);
    // Every move trims the project as it was when the drag began, so the
    // result follows the pointer instead of compounding.
    const base = useEditor.getState().project;
    const move = (e) => {
      const raw = toTime(localX(e));
      const { t, snapped } = snapTo(raw, [seg.id]);
      setSnapX(snapped != null ? toX(snapped) : null);
      s.commit(ops.trimSegment(base, seg.id, edge, t), { mergeKey: `trim:${seg.id}:${edge}`, base });
    };
    const up = () => {
      setSnapX(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ------------------------------------------------- drop from the panels
  const onDragOver = (event) => {
    if (!event.dataTransfer.types.includes("application/x-openedit")) return;
    event.preventDefault();
    setDropY(localY(event));
    setSkim(localX(event));
  };
  const onDrop = (event) => {
    const data = event.dataTransfer.getData("application/x-openedit");
    setDropY(null);
    if (!data) return;
    event.preventDefault();
    const payload = JSON.parse(data);
    const at = toTime(localX(event));
    const y = localY(event);
    const over = layout.find((r) => y >= r.top && y < r.top + r.height);
    if (payload.materialId) {
      const material = project.materials[payload.materialId];
      const visual = material && (material.kind === "video" || material.kind === "image");
      const overlay = visual && !(over?.track.main) && over !== undefined ? true : visual && !over && y < (layout.find((r) => r.track.main)?.top ?? 0);
      s.addToTimeline(payload.materialId, { at, overlay, trackId: over?.track.kind === trackKind(material) ? over.track.id : null });
    } else if (payload.generate) {
      s.addGenerated(payload.generate.kind, payload.generate.fields, { at, duration: payload.generate.duration || 3 * US });
    } else if (payload.transition && over?.track.main) {
      // Drop a transition near a cut on the main track.
      const segs = over.track.segments;
      let best = null;
      for (let i = 0; i < segs.length - 1; i += 1) {
        const cut = segmentEnd(segs[i]);
        if (!best || Math.abs(cut - at) < Math.abs(best.cut - at)) best = { cut, seg: segs[i] };
      }
      if (best) s.update(best.seg.id, { transition: { id: payload.transition, duration: 500_000 } });
    }
  };

  const onWheel = (event) => {
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      const el = scrollRef.current;
      const x = localX(event);
      const t = toTime(x);
      const next = Math.max(2, Math.min(2000, zoom * Math.exp(-event.deltaY * 0.01)));
      s.setZoom(next);
      requestAnimationFrame(() => {
        el.scrollLeft = LEFT + (t / US) * next - (event.clientX - el.getBoundingClientRect().left);
      });
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // Ruler ticks: pick a step that leaves ~90 px between labels.
  const ticks = useMemo(() => {
    const steps = [1 / 30, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find((v) => v * zoom >= 90) || 600;
    const out = [];
    const end = (width - LEFT) / zoom;
    for (let t = 0; t <= end; t += step) out.push(t);
    return { step, list: out };
  }, [zoom, width]);

  const sel = selection[0] && findSegment(project, selection[0]);
  const frame = frameDuration(project);

  return (
    <div className="timeline">
      <div className="ttools">
        <button className="iconbtn" title="Undo (⌘Z)" disabled={!s.canUndo} onClick={s.undo}><Icon name="undo" /></button>
        <button className="iconbtn" title="Redo (⇧⌘Z)" disabled={!s.canRedo} onClick={s.redo}><Icon name="redo" /></button>
        <div className="sep" />
        <button className={`iconbtn ${tool === "select" ? "on" : ""}`} title="Select (V)" onClick={() => s.set({ tool: "select" })}><Icon name="select" /></button>
        <button className={`iconbtn ${tool === "split" ? "on" : ""}`} title="Split mode: click a clip to cut it (C)" onClick={() => s.set({ tool: "split" })}><Icon name="split" stroke={2.2} /></button>
        <div className="sep" />
        <button className="iconbtn" title="Split (⌘K)" onClick={s.split}><Icon name="split" /></button>
        <button className="iconbtn" title="Delete left (Q)" disabled={!sel} onClick={() => s.trimToPlayhead("left")}><Icon name="deleteLeft" /></button>
        <button className="iconbtn" title="Delete right (W)" disabled={!sel} onClick={() => s.trimToPlayhead("right")}><Icon name="deleteRight" /></button>
        <button className="iconbtn" title="Delete" disabled={!selection.length} onClick={s.deleteSelection}><Icon name="trash" /></button>
        <button className="iconbtn" title="Add marker (M)" onClick={() => s.commit(ops.addMarker(project, time), { label: "Marker" })}><Icon name="marker" /></button>
        <button className="iconbtn" title="Freeze frame" disabled={!sel || sel.segment.freeze || !(project.materials[sel.segment.materialId]?.kind === "video")} onClick={() => s.commit(ops.freezeFrame(project, sel.segment.id, time), { label: "Freeze" })}><Icon name="freeze" /></button>
        <button className="iconbtn" title="Reverse" disabled={!sel || project.materials[sel.segment.materialId]?.kind !== "video"} onClick={() => s.update(sel.segment.id, { reverse: !sel.segment.reverse })}><Icon name="reverse" /></button>
        <button className="iconbtn" title="Mirror" disabled={!sel?.segment.transform} onClick={() => s.update(sel.segment.id, { transform: { flipH: !sel.segment.transform.flipH } })}><Icon name="mirror" /></button>
        <button className="iconbtn" title="Rotate 90°" disabled={!sel?.segment.transform} onClick={() => s.update(sel.segment.id, { transform: { rotation: ((sel.segment.transform.rotation || 0) + 90) % 360 } })}><Icon name="rotate" /></button>
        <button className="iconbtn" title="Crop" disabled={!sel?.segment.crop} onClick={() => useEditor.setState({ inspectorTab: "video", dialogs: { crop: sel.segment.id } })}><Icon name="crop" /></button>
        <div className="spacer" />
        <button className="iconbtn" title="Record voiceover" onClick={() => useEditor.setState({ leftTab: "audio", leftSub: "record" })}><Icon name="mic" /></button>
        <button className={`iconbtn ${s.mainMagnet ? "on" : ""}`} title="Main track magnet (⇧⌫)" onClick={() => s.set({ mainMagnet: !s.mainMagnet })}><Icon name="magnet" /></button>
        <button className={`iconbtn ${s.snapping ? "on" : ""}`} title="Auto snapping (S)" onClick={() => s.set({ snapping: !s.snapping })}><Icon name="snap" /></button>
        <button className={`iconbtn ${s.linkage ? "on" : ""}`} title="Linkage (⌘L)" onClick={() => s.set({ linkage: !s.linkage })}><Icon name="link" /></button>
        <button className={`iconbtn ${s.previewAxis ? "on" : ""}`} title="Preview axis (⇧P)" onClick={() => s.set({ previewAxis: !s.previewAxis })}><Icon name="axis" /></button>
        <div className="sep" />
        <button className="iconbtn" title="Fit (⇧Z)" onClick={() => hub.fitTimeline()}><Icon name="fit" /></button>
        <button className="iconbtn" title="Zoom out (-)" onClick={() => s.setZoom(zoom / 1.3)}><Icon name="zoomOut" /></button>
        <input type="range" min="0" max="100" value={Math.round((Math.log(zoom / 2) / Math.log(1000)) * 100)} onChange={(e) => s.setZoom(2 * Math.pow(1000, e.target.value / 100))} />
        <button className="iconbtn" title="Zoom in (+)" onClick={() => s.setZoom(zoom * 1.3)}><Icon name="zoomIn" /></button>
      </div>
      <div className="tarea">
        <div className="theads">
          <div ref={headRef} style={{ position: "relative", height: contentHeight }}>
            {layout.map(({ track, top, height }) => (
              <div key={track.id} className={`thead ${track.main ? "main" : ""}`} style={{ top, height }}>
                <button className="iconbtn" title={track.locked ? "Unlock" : "Lock"} onClick={() => s.commit(ops.setTrack(project, track.id, { locked: !track.locked }))}><Icon name={track.locked ? "lock" : "unlock"} size={13} /></button>
                {track.kind !== "audio" && <button className="iconbtn" title={track.hidden ? "Show" : "Hide"} onClick={() => s.commit(ops.setTrack(project, track.id, { hidden: !track.hidden }))}><Icon name={track.hidden ? "eyeOff" : "eye"} size={13} /></button>}
                {(track.kind === "audio" || track.kind === "video") && <button className="iconbtn" title={track.muted ? "Unmute" : "Mute"} onClick={() => s.commit(ops.setTrack(project, track.id, { muted: !track.muted }))}><Icon name={track.muted ? "mute" : "volume"} size={13} /></button>}
              </div>
            ))}
          </div>
        </div>
        <div className="tscroll" ref={scrollRef} style={{ cursor: tool === "split" ? "crosshair" : undefined }} onScroll={onScroll} onPointerDown={onBackgroundDown} onDragOver={onDragOver} onDragLeave={() => { setDropY(null); setSkim(null); }} onDrop={onDrop}
          onPointerMove={(e) => s.previewAxis && setSkim(localX(e))} onPointerLeave={() => setSkim(null)}>
          <div className="tcontent" style={{ width, height: contentHeight }}>
            <div className="ruler" style={{ width }}>
              {ticks.list.map((t) => (
                <div key={t}>
                  <div className="tick" style={{ left: LEFT + t * zoom, height: 8 }} />
                  <div className="tlabel" style={{ left: LEFT + t * zoom }}>{rulerLabel(t, ticks.step, project.fps)}</div>
                  {[1, 2, 3, 4].map((k) => <div key={k} className="tick" style={{ left: LEFT + (t + (ticks.step * k) / 5) * zoom, height: 4 }} />)}
                </div>
              ))}
              {project.markers.map((m) => <div key={m.id} className="marker" style={{ left: toX(m.time), background: m.color }} title={m.label || formatTimecode(m.time, project.fps)} />)}
            </div>
            {layout.map((row) => (
              <TrackRow key={row.track.id} row={row} project={project} zoom={zoom} toX={toX} selection={selection} drag={drag}
                onClipDown={onClipDown} onEdgeDown={onEdgeDown} frame={frame} />
            ))}
            {layout.find((r) => r.track.main) && (
              <Cover top={layout.find((r) => r.track.main).top} height={HEIGHTS.main} />
            )}
            {s.range && (s.range.start != null || s.range.end != null) && (
              <div className="marquee" style={{ left: toX(s.range.start ?? 0), width: Math.max(1, toX(s.range.end ?? duration) - toX(s.range.start ?? 0)), top: RULER, bottom: 0, height: contentHeight - RULER, background: "rgba(124,108,255,0.08)" }} />
            )}
            {dropY != null && <div className="tdrop" style={{ top: dropY }} />}
            {snapX != null && <div className="snapline" style={{ left: snapX }} />}
            {skim != null && s.previewAxis && <div className="skim" style={{ left: skim }} />}
            {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
            <div className="playhead" style={{ left: toX(time) }} onPointerDown={(e) => e.stopPropagation()} />
            {layout.length === 1 && layout[0].track.segments.length === 0 && (
              <div style={{ position: "absolute", left: LEFT + 20, top: layout[0].top + 20, color: "var(--text-3)" }}>Drag media here to start</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function trackKind(material) {
  if (!material) return null;
  return material.kind === "image" ? "video" : material.kind;
}

function rulerLabel(t, step, fps) {
  if (step < 1) {
    const whole = Math.floor(t + 1e-6);
    const f = Math.round((t - whole) * fps);
    return f === 0 ? `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}` : `${f}f`;
  }
  const m = Math.floor(t / 60);
  const sec = Math.round(t % 60);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function Cover({ top, height }) {
  const project = useEditor((s) => s.project);
  const first = project.tracks.find((t) => t.main)?.segments[0];
  const info = useEditor((s) => (first ? s.mediaInfo[first.materialId] : null));
  return (
    <div className="cover" style={{ left: 10, top, height }} title="Cover" onPointerDown={(e) => e.stopPropagation()} onClick={() => useEditor.setState({ dialogs: { cover: true } })}>
      {info?.thumbnails?.[0] && <img src={info.thumbnails[0]} alt="" />}
      <span>Cover</span>
    </div>
  );
}

function TrackRow({ row, project, zoom, toX, selection, drag, onClipDown, onEdgeDown }) {
  const { track, top, height } = row;
  return (
    <div className={`track ${track.main ? "main" : ""} ${track.locked ? "locked" : ""}`} style={{ top, height, opacity: track.hidden ? 0.45 : 1 }}>
      {track.segments.map((seg, index) => {
        const dragging = drag?.id === seg.id;
        const material = project.materials[seg.materialId];
        const left = toX(dragging ? drag.start : seg.start);
        const w = Math.max(4, (seg.duration / US) * zoom);
        const style = { left, width: w, opacity: dragging ? 0.75 : 1 };
        if (dragging && drag.y != null) style.transform = `translateY(${drag.y - top - height / 2}px)`;
        const kind = materialKindClass(material, track);
        const keyTimes = [...new Set(Object.values(seg.keyframes || {}).flat().map((k) => k.t))];
        return (
          <div key={seg.id} className={`clip ${kind} ${selection.includes(seg.id) ? "sel" : ""}`} style={style} onPointerDown={(e) => onClipDown(e, row, seg)}
            onDoubleClick={() => useEditor.setState({ inspectorTab: null })}>
            {(kind === "video" || kind === "image") && <Thumbs seg={seg} material={material} width={w} height={height} />}
            {(kind === "audio" || (kind === "video" && material?.hasAudio)) && <Wave seg={seg} material={material} width={w} height={kind === "audio" ? height - 14 : 18} />}
            <div className="cname">
              {seg.speed !== 1 && <span>{seg.speed}x</span>}
              {seg.reverse && <span>⟲</span>}
              {seg.freeze && <span>❄</span>}
              <span>{clipLabel(seg, material)}</span>
            </div>
            {keyTimes.map((t) => <div key={t} className="kfdot" style={{ left: (t / US) * zoom }} />)}
            <div className="edge l" onPointerDown={(e) => onEdgeDown(e, row, seg, "left")} />
            <div className="edge r" onPointerDown={(e) => onEdgeDown(e, row, seg, "right")} />
            {track.main && index < track.segments.length - 1 && (
              <div className="trans" title={seg.transition ? `Transition: ${seg.transition.id}` : "Add transition"}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); useEditor.setState({ selection: [seg.id], inspectorTab: "transition", leftTab: "transitions" }); }}>
                {seg.transition ? "⧓" : "+"}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function clipLabel(seg, material) {
  if (!material) return "Missing media";
  if (material.kind === "text") return seg.text ?? material.text ?? "Text";
  if (material.kind === "sticker") return material.emoji || material.name || "Sticker";
  if (material.kind === "effect" || material.kind === "filter") return material.name;
  if (material.kind === "adjust") return "Adjustment";
  return `${material.name || "Clip"}  ${formatTimecode(seg.duration, 30).slice(3, 8)}`;
}

function Thumbs({ seg, material, width, height }) {
  const info = useEditor((s) => s.mediaInfo[material?.id]);
  const list = info?.thumbnails || [];
  if (!list.length) return null;
  const tile = Math.max(24, (height - 2) * ((material.width || 16) / (material.height || 9)));
  const count = Math.min(200, Math.ceil(width / tile));
  const srcDur = material.duration || 1;
  return (
    <div className="thumbs">
      {Array.from({ length: count }, (_, i) => {
        if (material.kind === "image") return <img key={i} src={list[0]} style={{ width: tile }} alt="" />;
        const local = ((i * tile) / width) * seg.duration;
        const st = sourceTimeAt({ ...seg, start: 0 }, local);
        const idx = Math.min(list.length - 1, Math.max(0, Math.floor((st / srcDur) * list.length)));
        return <img key={i} src={list[idx]} style={{ width: tile }} alt="" />;
      })}
    </div>
  );
}

function Wave({ seg, material, width, height }) {
  const ref = useRef(null);
  const info = useEditor((s) => s.mediaInfo[material?.id]);
  const waveform = info?.waveform;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = Math.min(16000, Math.max(1, Math.round(width)));
    canvas.width = w;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, height);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    if (!waveform?.peaks?.length) return;
    const pps = waveform.peaksPerSecond;
    const gain = Math.min(2, seg.volume ?? 1);
    for (let x = 0; x < w; x += 2) {
      const local = (x / width) * seg.duration;
      const st = sourceTimeAt({ ...seg, start: 0 }, local) / US;
      const peak = waveform.peaks[Math.floor(st * pps)] || 0;
      const h = Math.max(1, Math.min(1, peak * gain) * height);
      ctx.fillRect(x, height - h, 1.5, h);
    }
  }, [waveform, width, height, seg.sourceStart, seg.duration, seg.speed, seg.volume, seg.reverse]);
  return <canvas ref={ref} className="wave" style={{ height }} />;
}
