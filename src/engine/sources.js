// Keeps one decoder (a <video> element) per active segment and one image per
// still material, and keeps them in step with the timeline.
//
// Preview mode: elements play at the clip's speed and are nudged back when
// they drift. Exact mode (export, paused scrubbing): every element is seeked
// to the exact source time and the caller waits for the frame.

const DRIFT_S = 0.15;

function waitEvent(target, name, timeoutMs) {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      target.removeEventListener(name, done);
      resolve();
    };
    target.addEventListener(name, done, { once: true });
    timer = setTimeout(done, timeoutMs);
  });
}

export class Sources {
  // urlFor(material) → URL the element can load
  constructor({ urlFor, audioContext = null }) {
    this.urlFor = urlFor;
    this.videos = new Map(); // segmentId → { element, materialId, gain }
    this.images = new Map(); // materialId → HTMLImageElement
    this.idle = [];          // spare video elements
    this.audioContext = audioContext;
    this.playing = false;
    this.muted = false;
  }

  image(material) {
    let image = this.images.get(material.id);
    if (!image) {
      image = new Image();
      image.decoding = "async";
      image.src = this.urlFor(material);
      this.images.set(material.id, image);
    }
    return image.complete && image.naturalWidth ? image : null;
  }

  video(segment, material) {
    let entry = this.videos.get(segment.id);
    if (entry && entry.materialId !== material.id) {
      this.recycle(segment.id);
      entry = null;
    }
    if (!entry) {
      const element = this.idle.pop() || document.createElement("video");
      element.playsInline = true;
      element.preload = "auto";
      element.crossOrigin = "anonymous";
      const url = this.urlFor(material);
      if (element.dataset.url !== url) {
        element.src = url;
        element.dataset.url = url;
      }
      entry = { element, materialId: material.id, gain: null, source: null };
      this.attachAudio(entry);
      this.videos.set(segment.id, entry);
    }
    return entry;
  }

  // Routes an element through a gain node so volume can exceed 100 %.
  attachAudio(entry) {
    if (!this.audioContext || entry.source) return;
    try {
      entry.source = this.audioContext.createMediaElementSource(entry.element);
      entry.gain = this.audioContext.createGain();
      entry.source.connect(entry.gain).connect(this.audioContext.destination);
    } catch {
      entry.source = null;
    }
  }

  recycle(segmentId) {
    const entry = this.videos.get(segmentId);
    if (!entry) return;
    entry.element.pause();
    this.videos.delete(segmentId);
    // Elements wired into Web Audio can't be rewired; only reuse plain ones.
    if (!entry.source && this.idle.length < 6) this.idle.push(entry.element);
    else {
      entry.element.removeAttribute("src");
      entry.element.load();
    }
  }

  elementFor(layer) {
    const material = layer.material;
    if (material.kind === "image") return this.image(material);
    if (material.kind !== "video") return null;
    const entry = this.videos.get(layer.segment.id);
    if (!entry) return null;
    return entry.element.readyState >= 2 ? entry.element : null;
  }

  // Brings decoders in line with a resolved frame plus the clips coming up.
  // `upcoming`: [{ segment, material }] from resolve.upcomingSegments.
  sync(frame, upcoming, { playing }) {
    this.playing = playing;
    const visual = [];
    for (const layer of frame.layers) {
      if (layer.type === "media") visual.push(layer);
      if (layer.type === "transition") {
        if (layer.from?.type === "media") visual.push(layer.from);
        if (layer.to?.type === "media") visual.push(layer.to);
      }
    }
    const keep = new Set();
    const audible = new Map(frame.audio.map((item) => [item.segment.id, item]));
    const timeOf = new Map();
    for (const layer of visual) if (layer.material.kind === "video") timeOf.set(layer.segment.id, { segment: layer.segment, material: layer.material, sourceTime: layer.sourceTime });
    for (const item of frame.audio) if (!timeOf.has(item.segment.id)) timeOf.set(item.segment.id, { segment: item.segment, material: item.material, sourceTime: item.sourceTime });

    for (const [segmentId, info] of timeOf) {
      keep.add(segmentId);
      if (info.material.kind !== "video" && info.material.kind !== "audio") continue;
      const entry = this.video(info.segment, info.material);
      const element = entry.element;
      const target = info.sourceTime / 1e6;
      const segment = info.segment;
      const smooth = playing && !segment.reverse && !segment.freeze && !segment.speedCurve;
      const audio = audible.get(segmentId);
      const gain = this.muted || !audio ? 0 : audio.gain;
      if (entry.gain) {
        entry.gain.gain.value = gain;
        element.volume = 1;
      } else {
        element.volume = Math.min(1, Math.max(0, gain));
      }
      element.muted = gain === 0;
      if (smooth) {
        const rate = Math.min(16, Math.max(0.0625, segment.speed || 1));
        if (Math.abs(element.playbackRate - rate) > 1e-3) element.playbackRate = rate;
        element.preservesPitch = segment.keepPitch !== false;
        if (Math.abs(element.currentTime - target) > DRIFT_S * Math.max(1, rate)) element.currentTime = target;
        if (element.paused) element.play().catch(() => {});
      } else {
        if (!element.paused) element.pause();
        if (Math.abs(element.currentTime - target) > 0.5 / 30) element.currentTime = target;
      }
    }
    // Warm up decoders for clips about to start.
    for (const { segment, material } of upcoming) {
      if (keep.has(segment.id) || !material || (material.kind !== "video" && material.kind !== "audio")) continue;
      keep.add(segment.id);
      const entry = this.video(segment, material);
      if (!entry.element.paused) entry.element.pause();
      const start = segment.sourceStart / 1e6;
      if (Math.abs(entry.element.currentTime - start) > 0.05 && !entry.element.seeking) entry.element.currentTime = start;
    }
    for (const segmentId of [...this.videos.keys()]) if (!keep.has(segmentId)) this.recycle(segmentId);
  }

  // Exact mode: seeks every element in `frame` and waits until each has the
  // frame decoded. Used for export and still-frame capture.
  async settle(frame) {
    this.sync(frame, [], { playing: false });
    const waits = [];
    const layers = [];
    for (const layer of frame.layers) {
      if (layer.type === "media") layers.push(layer);
      if (layer.type === "transition") layers.push(layer.from, layer.to);
    }
    for (const layer of layers) {
      if (!layer) continue;
      if (layer.material.kind === "image") {
        const image = this.images.get(layer.material.id) || (this.image(layer.material), this.images.get(layer.material.id));
        if (!image.complete) waits.push(waitEvent(image, "load", 5000));
        continue;
      }
      const entry = this.videos.get(layer.segment.id);
      if (!entry) continue;
      const element = entry.element;
      const target = layer.sourceTime / 1e6;
      waits.push((async () => {
        if (element.readyState < 1) await waitEvent(element, "loadedmetadata", 8000);
        const clamped = Math.min(target, Math.max(0, (element.duration || target) - 0.001));
        // sync() may already have started this seek; wait for whichever seek is in flight.
        if (Math.abs(element.currentTime - clamped) > 1e-4) element.currentTime = clamped;
        if (element.seeking) await waitEvent(element, "seeked", 5000);
        // loadeddata fires only once per load; after a seek the frame is ready at canplay.
        if (element.readyState < 2) await waitEvent(element, "canplay", 2000);
        if (element.requestVideoFrameCallback) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 120);
            element.requestVideoFrameCallback(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      })());
    }
    await Promise.all(waits);
  }

  pauseAll() {
    for (const entry of this.videos.values()) entry.element.pause();
  }

  dispose() {
    for (const segmentId of [...this.videos.keys()]) this.recycle(segmentId);
    for (const element of this.idle) {
      element.removeAttribute("src");
      element.load();
    }
    this.idle = [];
    this.images.clear();
  }
}
