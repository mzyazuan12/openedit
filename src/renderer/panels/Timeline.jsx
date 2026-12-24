// The timeline: toolbar, track heads, ruler, tracks and clips.

import { useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { US, projectDuration, segmentEnd, findSegment, MAX_VIDEO_TRACKS } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { Toolbar } from "../timeline/Toolbar.jsx";
import { Ruler, useViewport } from "../timeline/Ruler.jsx";
import { TrackHeads } from "../timeline/TrackHeads.jsx";
import { Clip } from "../timeline/Clip.jsx";
import { KeyframeLane } from "../timeline/KeyframeLane.jsx";
import { ContextMenu } from "../timeline/ContextMenu.jsx";
import { TimelineDialogs } from "../timeline/Dialogs.jsx";
import { TIcon } from "../timeline/icons.jsx";
import { useTimelineUI } from "../timeline/ui.js";
import { LEFT, RULER, trackLayout, dragPointer } from "../timeline/geometry.js";
import { seek, skim, endSkim, stopShuttle } from "../timeline/transport.js";
import * as act from "../timeline/actions.js";
import { extractAudio } from "../audio/index.js";
import { pathsOf } from "../bridge.js";
import "../timeline/timeline.css";

const SNAP_PX = 8;

export function Timeline() {
  const project = useEditor((s) => s.project);
  const zoom = useEditor((s) => s.zoom);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const range = useEditor((s) => s.range);
  const previewAxis = useEditor((s) => s.previewAxis);
  const expanded = useTimelineUI((s) => s.expanded);

  const scrollRef = useRef(null);
  const headRef = useRef(null);
  const [drag, setDrag] = useState(null);       // live clip drag
  const [snapX, setSnapX] = useState(null);
  const [hoverX, setHoverX] = useState(null);   // preview / split axis
  const [drop, setDrop] = useState(null);       // { y } or { x, top, height }
  const [marquee, setMarquee] = useState(null);
  const view = useViewport(scrollRef);

  const duration = projectDuration(project);
  const width = Math.max(LEFT + ((duration + 30 * US) / US) * zoom, view.width);
  const { rows, height } = useMemo(() => trackLayout(project.tracks, expanded, view.height), [project.tracks, expanded, view.height]);
  const contentHeight = Math.max(height, view.height);
  const empty = project.tracks.every((t) => !t.segments.length);

  const toX = (t) => LEFT + (t / US) * zoom;
  const toTime = (x) => Math.max(0, ((x - LEFT) / zoom) * US);
  const localX = (e) => e.clientX - scrollRef.current.getBoundingClientRect().left + scrollRef.current.scrollLeft;
  const localY = (e) => e.clientY - scrollRef.current.getBoundingClientRect().top + scrollRef.current.scrollTop;
  const rowAt = (y) => rows.find((r) => y >= r.top && y < r.top + r.height + r.lane);

  // Snaps `t` to edges, markers, beats and the playhead. ⌘ holds it off.
  const snapTime = (t, event, { exclude = [], playhead = true, markers = true } = {}) => {
    const state = useEditor.getState();
    if (!state.snapping || event?.metaKey || event?.ctrlKey) {
      setSnapX(null);
      return t;
    }
    const source = markers ? state.project : { ...state.project, markers: [] };
    const points = ops.snapPoints(source, { exclude, playhead: playhead ? state.time : null });
    const out = ops.snap(t, points, (SNAP_PX / state.zoom) * US);
    setSnapX(points.includes(out) && Math.abs(out - t) <= (SNAP_PX / state.zoom) * US ? LEFT + (out / US) * state.zoom : null);
    return out;
  };

  const autoScroll = (e) => {
    const el = scrollRef.current;
    const box = el.getBoundingClientRect();
    if (e.clientX > box.right - 20) el.scrollLeft += 12;
    else if (e.clientX < box.left + 20) el.scrollLeft -= 12;
    if (e.clientY > box.bottom - 20) el.scrollTop += 8;
    else if (e.clientY < box.top + RULER + 12) el.scrollTop -= 8;
  };

  useEffect(() => {
    hub.fitTimeline = () => {
      const state = useEditor.getState();
      state.setZoom(act.fitZoom(scrollRef.current?.clientWidth || 800, state.project));
      if (scrollRef.current) scrollRef.current.scrollLeft = 0;
    };
    return () => {
      hub.fitTimeline = null;
      stopShuttle();
      endSkim();
    };
  }, []);

  // Keep the playhead in view.
  useEffect(() => {
    const el = scrollRef.current;
    const x = LEFT + (time / US) * useEditor.getState().zoom;
    if (x > el.scrollLeft + el.clientWidth - (playing ? 40 : 4)) el.scrollLeft = playing ? x - 80 : x - el.clientWidth + 60;
    else if (x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60);
  }, [time, playing]);

  useEffect(() => {
    if (!previewAxis) endSkim();
  }, [previewAxis]);

  // Thumbnails and waveforms for clips whose media was not analysed yet.
  const requested = useRef(new Set());
  useEffect(() => {
    const state = useEditor.getState();
    const lists = [project.tracks, ...Object.values(project.materials).filter((m) => m.kind === "compound").map((m) => m.timeline.tracks)];
    for (const tracks of lists) {
      for (const track of tracks) {
        for (const segment of track.segments) {
          let material = project.materials[segment.materialId];
          if (material?.extractedFrom) material = project.materials[material.extractedFrom] || material;
          const key = `${project.id}:${material?.id}`;
          if (!material?.path || state.mediaInfo[material.id] || requested.current.has(key)) continue;
          requested.current.add(key);
          state.loadMediaInfo(material);
        }
      }
    }
  }, [project]);

  const overlayCount = ops.videoTrackCount(project) - 1;
  const warned = useRef(false);
  useEffect(() => {
    if (overlayCount > 4 && !warned.current) act.toast(overlayCount >= MAX_VIDEO_TRACKS - 1 ? "Track limit reached" : "Video play might lag");
    warned.current = overlayCount > 4;
  }, [overlayCount]);

  // ⌘/pinch zooms around the pointer, ⌥ scrolls sideways.
  useEffect(() => {
    const el = scrollRef.current;
    const onWheel = (event) => {
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        const state = useEditor.getState();
        const offset = event.clientX - el.getBoundingClientRect().left;
        const at = (offset + el.scrollLeft - LEFT) / state.zoom;
        const next = Math.max(2, Math.min(2000, state.zoom * Math.exp(-event.deltaY * 0.01)));
        state.setZoom(next);
        requestAnimationFrame(() => {
          el.scrollLeft = LEFT + at * next - offset;
        });
      } else if (event.altKey) {
        event.preventDefault();
        el.scrollLeft += event.deltaY + event.deltaX;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ---------------------------------------------------------------- clips
  const onClipDown = (event, segment) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    stopShuttle();
    useTimelineUI.getState().closeMenu();
    const state = useEditor.getState();
    const row = rows.find((r) => r.track.segments.some((s) => s.id === segment.id));
    if (!row) return;
    if (tool === "split") {
      if (row.track.locked) return;
      const at = snapTime(toTime(localX(event)), event);
      setSnapX(null);
      state.commit(ops.splitAt(state.project, at, [segment.id]), { label: "Split" });
      return;
    }
    if (tool === "selectRight") return act.selectSide(segment.start, "right");
    if (tool === "selectLeft") return act.selectSide(segmentEnd(segment), "left");

    const own = ops.expandSelection(state.project, [segment.id]);
    const additive = event.shiftKey || event.metaKey;
    if (additive) {
      if (state.selection.includes(segment.id)) {
        state.select(state.selection.filter((id) => !own.includes(id)));
        return;
      }
      state.select(own, { add: true });
    } else if (!state.selection.includes(segment.id)) {
      state.select(own);
    }
    if (row.track.locked) return;

    const base = state.project;
    const ids = useEditor.getState().selection.filter((id) => !findSegment(base, id)?.track.locked);
    const earliest = Math.min(...ids.map((id) => findSegment(base, id).segment.start));
    const x0 = localX(event);
    const y0 = localY(event);
    const copy = event.altKey; // ⌥-drag leaves a copy behind
    let last = null;
    dragPointer(
      (e) => {
        const dx = localX(e) - x0;
        const dy = localY(e) - y0;
        if (!last && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        autoScroll(e);
        let start = Math.max(0, segment.start + (dx / zoom) * US);
        const a = snapTime(start, e, { exclude: ids });
        const b = snapTime(start + segment.duration, e, { exclude: ids }) - segment.duration;
        const da = a === start ? Infinity : Math.abs(a - start);
        const db = b === start ? Infinity : Math.abs(b - start);
        if (da <= db && da !== Infinity) start = snapTime(start, e, { exclude: ids });
        else if (db !== Infinity) start = snapTime(start + segment.duration, e, { exclude: ids }) - segment.duration;
        const delta = Math.round(Math.max(start - segment.start, -earliest));

        const y = localY(e);
        const over = rowAt(y);
        const bottom = rows[rows.length - 1].top + rows[rows.length - 1].height;
        const newTrack = !over && (y < rows[0].top - 4 || y > bottom + 4);
        const trackId = over && over.track.kind === row.track.kind && !over.track.locked ? over.track.id : row.track.id;
        last = { ids, primary: segment.id, delta, dx: (delta / US) * zoom, dy, trackId, newTrack, copy };
        setDrag(last);

        const target = rows.find((r) => r.track.id === trackId);
        if (!newTrack && target?.track.main && ops.magnetOn(base)) {
          const rest = { ...target.track, segments: target.track.segments.filter((s) => !ids.includes(s.id) || copy) };
          const index = ops.mainInsertIndex(rest, segment.start + delta + segment.duration / 2);
          const next = rest.segments[index];
          const previous = rest.segments[index - 1];
          setDrop({ x: toX(next ? next.start : previous ? segmentEnd(previous) : 0), top: target.top, height: target.height });
        } else {
          setDrop(newTrack ? { y } : null);
        }
      },
      () => {
        setSnapX(null);
        setDrop(null);
        setDrag(null);
        if (!last) {
          if (!additive) useEditor.getState().select(own);
          return;
        }
        const current = useEditor.getState();
        let from = base;
        let moving = ids;
        let primaryId = segment.id;
        let delta = last.delta;
        if (copy) {
          const result = ops.duplicateSegments(base, ids);
          if (!result.ids.length) return;
          from = result.project;
          moving = result.ids;
          const order = base.tracks.flatMap((t) => t.segments).filter((s) => ids.includes(s.id)).map((s) => s.id);
          primaryId = result.ids[order.indexOf(segment.id)] || result.ids[0];
          delta = segment.start + last.delta - findSegment(from, primaryId).segment.start;
        }
        const next = ops.moveSegments(from, moving, { primaryId, delta, trackId: last.trackId, newTrack: last.newTrack });
        current.commit(next, { label: copy ? "Duplicate" : "Move", select: moving });
      },
    );
  };

  const onEdge = (event, segment, edge) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    stopShuttle();
    const state = useEditor.getState();
    if (!state.selection.includes(segment.id)) state.select(ops.expandSelection(state.project, [segment.id]));
    // Every move trims the project as it was when the drag began, so the
    // result follows the pointer instead of compounding.
    const base = state.project;
    const exclude = ops.expandSelection(base, [segment.id], { groups: false });
    dragPointer(
      (e) => {
        autoScroll(e);
        const t = snapTime(toTime(localX(e)), e, { exclude });
        useEditor.getState().commit(ops.trimSegment(base, segment.id, edge, t), { mergeKey: `trim:${segment.id}:${edge}`, label: "Trim", base });
      },
      () => setSnapX(null),
    );
  };

  const onClipMenu = (event, segment) => {
    event.preventDefault();
    event.stopPropagation();
    const state = useEditor.getState();
    if (!state.selection.includes(segment.id)) state.select(ops.expandSelection(state.project, [segment.id]));
    useTimelineUI.getState().openMenu(event.clientX, event.clientY, clipMenu(segment.id));
  };

  const onClipOpen = (segment) => {
    if (ops.isCompoundSegment(useEditor.getState().project, segment.id)) act.openCompound(segment.id);
    else useEditor.setState({ inspectorTab: null });
  };

  // ----------------------------------------------------------- background
  const onBackgroundDown = (event) => {
    if (event.button !== 0) return;
    const box = scrollRef.current.getBoundingClientRect();
    // Scroll bars.
    if (event.clientX > box.left + scrollRef.current.clientWidth || event.clientY > box.top + scrollRef.current.clientHeight) return;
    stopShuttle();
    const x0 = localX(event);
    const y0 = localY(event);
    if (tool === "selectRight") return act.selectSide(toTime(x0), "right");
    if (tool === "selectLeft") return act.selectSide(toTime(x0), "left");
    let last = null;
    const additive = event.shiftKey || event.metaKey;
    const before = additive ? useEditor.getState().selection : [];
    dragPointer(
      (e) => {
        const x1 = localX(e);
        const y1 = localY(e);
        if (!last && Math.abs(x1 - x0) + Math.abs(y1 - y0) <= 4) return;
        autoScroll(e);
        last = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
        setMarquee(last);
        const t0 = toTime(last.x);
        const t1 = toTime(last.x + last.w);
        const ids = [...before];
        for (const row of rows) {
          if (row.top + row.height < last.y || row.top > last.y + last.h || row.track.locked) continue;
          for (const s of row.track.segments) if (s.start < t1 && segmentEnd(s) > t0) ids.push(s.id);
        }
        act.selectClips([...new Set(ids)]);
      },
      () => {
        setMarquee(null);
        if (last) return;
        useEditor.getState().select([]);
        seek(toTime(x0));
      },
    );
  };

  const onBackgroundMenu = (event) => {
    event.preventDefault();
    const t = toTime(localX(event));
    useTimelineUI.getState().openMenu(event.clientX, event.clientY, [
      { label: "Paste", shortcut: "⌘V", disabled: !act.hasClipboard(), onClick: () => { seek(t); act.paste(); } },
      { label: "Select all", shortcut: "⌘A", disabled: empty, onClick: act.selectAll },
      { label: "Add marker", shortcut: "M", onClick: () => act.addMarker({ time: Math.round(t) }) },
    ]);
  };

  const onPointerMove = (event) => {
    if (event.buttons || (!previewAxis && tool !== "split")) return;
    const x = localX(event);
    setHoverX(x);
    if (previewAxis) skim(toTime(x), useTimelineUI.getState().skimMode);
  };

  const onPointerLeave = () => {
    setHoverX(null);
    endSkim();
  };

  // ------------------------------------------------- drop from the panels
  const onDragOver = (event) => {
    const { types } = event.dataTransfer;
    if (!types.includes("application/x-openedit") && !types.includes("Files")) return;
    event.preventDefault();
    const y = localY(event);
    setHoverX(localX(event));
    setDrop({ y });
  };

  const onDrop = (event) => {
    const data = event.dataTransfer.getData("application/x-openedit");
    setDrop(null);
    setHoverX(null);
    if (!data) {
      if (event.dataTransfer.files.length) dropFiles(event);
      return;
    }
    event.preventDefault();
    const payload = JSON.parse(data);
    const state = useEditor.getState();
    const at = Math.round(snapTime(toTime(localX(event)), event));
    setSnapX(null);
    const y = localY(event);
    const over = rowAt(y);
    const main = rows.find((r) => r.track.main);
    try {
      if (payload.materialId) {
        const material = state.project.materials[payload.materialId];
        if (!material) return;
        const kind = material.kind === "image" || material.kind === "compound" ? "video" : material.kind;
        const overlay = kind === "video" && (over ? !over.track.main : y < main.top);
        const trackId = over && over.track.kind === kind ? over.track.id : null;
        state.addToTimeline(payload.materialId, { at, overlay, trackId });
      } else if (payload.generate) {
        const { kind, fields, duration: length, transform } = payload.generate;
        state.addGenerated(kind, fields, { at, duration: length || 3 * US, transform });
      } else if (payload.transition && over?.track.main) {
        // Drop a transition near a cut on the main track.
        const segments = over.track.segments;
        let best = null;
        for (let i = 0; i < segments.length - 1; i += 1) {
          const cut = segmentEnd(segments[i]);
          if (!best || Math.abs(cut - at) < Math.abs(best.cut - at)) best = { cut, segment: segments[i] };
        }
        if (best) state.update(best.segment.id, { transition: { id: payload.transition, duration: 500_000 } });
      }
    } catch (error) {
      act.toast(error.message);
    }
  };

  // Files from Finder are imported, then placed one after another.
  const dropFiles = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const paths = pathsOf(event.dataTransfer.files);
    const over = rowAt(localY(event));
    let at = Math.round(snapTime(toTime(localX(event)), event));
    setSnapX(null);
    const state = useEditor.getState();
    for (const material of await state.importPaths(paths)) {
      const overlay = material.kind !== "audio" && Boolean(over && !over.track.main);
      const id = useEditor.getState().addToTimeline(material.id, { at, overlay });
      at = segmentEnd(findSegment(useEditor.getState().project, id).segment);
    }
  };

  const onScroll = () => {
    if (headRef.current) headRef.current.style.transform = `translateY(${-scrollRef.current.scrollTop}px)`;
  };

  const groupNumbers = new Map();
  for (const track of project.tracks) {
    for (const s of track.segments) if (s.groupId && !groupNumbers.has(s.groupId)) groupNumbers.set(s.groupId, groupNumbers.size + 1);
  }
  const dragging = drag && new Set(drag.ids);
  const selected = new Set(selection);
  const playheadX = toX(time);
  const snapped = snapX != null && Math.abs(snapX - playheadX) < 0.5;
  const rangeStart = range?.start ?? null;
  const rangeEnd = range?.end ?? null;
  const hasRange = rangeStart != null || rangeEnd != null;
  const rangeFrom = toX(rangeStart ?? 0);
  const rangeTo = toX(rangeEnd ?? duration);
  const rangeHidden = hasRange && (rangeTo < view.left || rangeFrom > view.left + view.width);

  return (
    <div className="tl-root">
      <Toolbar />
      <div className="tl-body">
        <TrackHeads rows={rows} height={contentHeight} headRef={headRef} />
        <div className={`tl-scroll tool-${tool}`} ref={scrollRef} onScroll={onScroll} onPointerDown={onBackgroundDown} onContextMenu={onBackgroundMenu}
          onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onDragOver={onDragOver} onDragLeave={() => { setDrop(null); setHoverX(null); }} onDrop={onDrop}>
          <div className="tl-content" style={{ width, height: contentHeight }}>
            <Ruler width={width} view={view} scrollRef={scrollRef} snapTime={snapTime} onSnap={setSnapX} />
            {rows.map((row) => (
              <div key={row.track.id} className={`tl-track ${row.track.main ? "main" : ""} ${row.track.locked ? "locked" : ""} ${row.track.hidden ? "hidden" : ""}`} style={{ top: row.top, height: row.height }}>
                {row.track.main && !row.track.segments.length && !empty && <div className="tl-main-empty" style={{ left: LEFT }}><TIcon name="media" size={20} /></div>}
                {row.track.segments.map((segment, index) => {
                  const moving = dragging?.has(segment.id);
                  return (
                    <Clip key={segment.id} segment={segment} material={project.materials[segment.materialId]} track={row.track} height={row.height - 2} zoom={zoom}
                      next={row.track.segments[index + 1]} selected={selected.has(segment.id)} groupNumber={groupNumbers.get(segment.groupId)}
                      left={toX(segment.start)} drag={moving ? { dx: drag.dx, dy: segment.id === drag.primary ? drag.dy : 0 } : null}
                      onDown={onClipDown} onEdge={onEdge} onMenu={onClipMenu} onOpen={onClipOpen} />
                  );
                })}
              </div>
            ))}
            {rows.flatMap((row) => row.track.segments.filter((s) => expanded[s.id]).map((segment) => (
              <KeyframeLane key={`lane-${segment.id}`} segment={segment} left={toX(segment.start)} width={(segment.duration / US) * zoom} top={row.top + row.height} zoom={zoom} />
            )))}
            {hasRange && (
              <div className="tl-range" style={{ height: contentHeight - RULER, top: RULER }}>
                <div className="tl-range-dim" style={{ left: 0, width: rangeFrom }} />
                <div className="tl-range-dim" style={{ left: rangeTo, width: Math.max(0, width - rangeTo) }} />
                {rangeStart != null && <div className="tl-range-line" style={{ left: rangeFrom }} />}
                {rangeEnd != null && <div className="tl-range-line" style={{ left: rangeTo }} />}
              </div>
            )}
            {drop?.y != null && <div className="tl-drop" style={{ top: drop.y }} />}
            {drop?.x != null && <div className="tl-insert" style={{ left: drop.x, top: drop.top, height: drop.height }} />}
            {snapX != null && <div className="tl-snapline" style={{ left: snapX }} />}
            {hoverX != null && tool === "split" && <div className="tl-splitaxis" style={{ left: hoverX }} />}
            {hoverX != null && previewAxis && tool !== "split" && <div className="tl-skim" style={{ left: hoverX }} />}
            {marquee && <div className="tl-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
            <div className={`tl-playline ${snapped ? "snapped" : ""}`} style={{ left: playheadX }} onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              stopShuttle();
              dragPointer((ev) => {
                autoScroll(ev);
                seek(snapTime(toTime(localX(ev)), ev, { playhead: false }));
              }, () => setSnapX(null));
            }} />
            <div className="tl-playtop" style={{ height: contentHeight }}>
              <span className={snapped ? "snapped" : ""} style={{ left: playheadX }}>
                <svg width="14" height="14" viewBox="0 0 14 14"><path d="M2 1h10v7l-5 5-5-5z" fill="currentColor" /></svg>
              </span>
            </div>
            {empty && (
              <button className="tl-empty" style={{ left: view.left + 12, width: Math.max(200, view.width - 24), top: Math.max(RULER + 8, (view.height - 70) / 2) }}
                onPointerDown={(e) => e.stopPropagation()} onClick={() => useEditor.getState().importMedia()}>
                <TIcon name="media" size={32} />
                <span>Drag material here and start to create</span>
              </button>
            )}
          </div>
        </div>
        {hasRange && (
          <div className="tl-range-pill">
            {rangeHidden && <span>Current area isn't included in the exported video</span>}
            <button onClick={act.cancelRange} title="Cancel range (⌥X)"><TIcon name="close" size={16} />Cancel</button>
          </div>
        )}
      </div>
      <ContextMenu />
      <TimelineDialogs />
    </div>
  );
}

// The right-click menu of a clip, for the current selection.
function clipMenu(segmentId) {
  const { project, selection, range } = useEditor.getState();
  const found = findSegment(project, segmentId);
  if (!found) return [];
  const { track, segment } = found;
  const material = project.materials[segment.materialId];
  const kind = material?.kind;
  const locked = track.locked;
  const compound = kind === "compound";
  const visual = Boolean(segment.transform) && track.kind !== "audio";
  const grouped = selection.some((id) => findSegment(project, id)?.segment.groupId);
  const sound = act.videoAudioAction();
  const ui = useTimelineUI.getState();
  return [
    { label: "Copy", shortcut: "⌘C", onClick: act.copy },
    { label: "Cut", shortcut: "⌘X", disabled: locked, onClick: act.cut },
    { label: "Paste", shortcut: "⌘V", disabled: !act.hasClipboard(), onClick: act.paste },
    { label: "Delete", shortcut: "⌫", disabled: locked, onClick: act.deleteSelection },
    { separator: true },
    { label: "Copy attributes", shortcut: "⌥⌘C", onClick: act.copyAttributes },
    { label: "Paste attributes", shortcut: "⌥⌘V", disabled: locked || !act.hasAttributeClipboard(), onClick: act.pasteAttributes },
    { separator: true },
    { label: "Group", shortcut: "⌘G", disabled: selection.length < 2, onClick: act.group },
    { label: "Ungroup", shortcut: "⇧⌘G", disabled: !grouped, onClick: act.ungroup },
    { label: "Create compound clip", shortcut: "⌥G", disabled: locked, onClick: act.createCompound },
    ...(compound ? [
      { label: "Open compound clip", onClick: () => act.openCompound(segmentId) },
      { label: "Undo compound clip", shortcut: "⌥⇧G", disabled: locked, onClick: act.breakCompound },
    ] : []),
    { separator: true },
    { label: segment.disabled ? "Show clip" : "Hide clip", shortcut: "⇧E", disabled: locked, onClick: act.toggleDisabled },
    { label: "Replace clip", disabled: locked || !(kind === "video" || kind === "image" || kind === "audio" || compound), onClick: () => ui.openDialog({ type: "replace", segmentId }) },
    ...(sound ? [{ label: sound.label, shortcut: "⇧⌘L", disabled: locked, onClick: sound.run }] : []),
    {
      label: "Edit",
      submenu: [
        { label: "Freeze", disabled: locked || kind !== "video", onClick: act.freeze },
        { label: "Reverse", disabled: locked || !(kind === "video" || compound), checked: Boolean(segment.reverse), onClick: act.reverse },
        { label: "Mirror", disabled: locked || !visual, onClick: act.mirror },
        { label: "Rotate", disabled: locked || !visual, onClick: act.rotate },
        { label: "Crop", disabled: locked || !segment.crop || compound, onClick: act.crop },
      ],
    },
    {
      label: "Range",
      submenu: [
        { label: "Select range from clip", shortcut: "⇧X", onClick: act.rangeFromSelection },
        { label: "Cancel range", shortcut: "⌥X", disabled: !range, onClick: act.cancelRange },
      ],
    },
    { label: useTimelineUI.getState().expanded[segmentId] ? "Hide keyframes" : "Show keyframes", shortcut: "⌥K", onClick: act.toggleKeyframePanel },
    { label: "Colour", swatches: [null, "#C2453D", "#C27A2C", "#A99B2F", "#3E8E4F", "#2C7FB8", "#6C5BC4", "#B04E8C"], onPick: act.setColor },
    { separator: true },
    { label: "Export selected clips", onClick: () => useEditor.setState({ exportOpen: { batch: useEditor.getState().selection } }) },
    ...(kind === "video" && material.hasAudio !== false ? [{ label: "Extract audio", onClick: () => extractAudio(segmentId) }] : []),
    { label: "Open file location", disabled: !material?.path || Boolean(material?.url), onClick: act.revealFile },
  ];
}
