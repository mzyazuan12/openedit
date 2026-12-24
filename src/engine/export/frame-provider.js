// Supplies the compositor with exact source frames during export.
//
// Video clips are read sequentially by FFmpeg in the main process (one decoder
// per clip), which is many times faster than seeking a <video> element for
// every output frame. Anything the decoder cannot serve — reversed clips, HDR
// sources, a failed decoder, or no decoder API at all — falls back to seeking
// an element. Images, text and stickers work as in the preview.

import { canDecode, decodePath, decodeRate, decodeSize, frameIndex, reusable } from "./frame-plan.js";

const PREFETCH_SKIP = 1;

function waitFor(target, name, timeoutMs) {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      target.removeEventListener(name, done);
      resolve();
    };
    target.addEventListener(name, done);
    timer = setTimeout(done, timeoutMs);
  });
}

function mediaLayers(frame) {
  const out = [];
  for (const layer of frame.layers) {
    if (layer.type === "media") out.push(layer);
    if (layer.type === "transition") {
      if (layer.from?.type === "media") out.push(layer.from);
      if (layer.to?.type === "media") out.push(layer.to);
    }
  }
  return out;
}

// Returns an object that behaves like the Player's Sources, with elementFor()
// and settle() replaced. `decoder` is window.openedit.xport (or null).
export function createFrameProvider({ sources, decoder, fps, width, height }) {
  const provider = Object.create(sources);
  const sessions = new Map();  // segment id → decoder session
  const ready = new Map();     // segment id → VideoFrame | ImageData | <video>
  const broken = new Set();    // segment ids that must use element seeking
  const stats = { decoded: 0, sought: 0, opened: 0 };

  async function closeSession(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    session.image?.close?.();
    session.pending?.promise.catch(() => {});
    await decoder.decodeClose(session.id).catch(() => {});
  }

  // Raw bytes → something WebGL can upload. YUV frames become VideoFrames, so
  // the GPU converts them exactly as it converts the preview's decoded video.
  function toImage(result, session) {
    const bytes = result.data;
    if (session.format === "rgba") {
      const pixels = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return new ImageData(pixels, session.width, session.height);
    }
    const matrix = { bt709: "bt709", bt601: "smpte170m", bt2020: "bt2020-ncl" }[session.color.matrix];
    const picture = new VideoFrame(bytes, {
      format: session.format === "i420a" ? "I420A" : "I420",
      codedWidth: session.width,
      codedHeight: session.height,
      timestamp: 0,
      colorSpace: {
        matrix,
        primaries: matrix === "smpte170m" ? "smpte170m" : "bt709",
        transfer: matrix === "smpte170m" ? "smpte170m" : "bt709",
        fullRange: session.color.range === "pc",
      },
    });
    // The texture upload reads width and height, which VideoFrame calls
    // displayWidth and displayHeight.
    picture.width = session.width;
    picture.height = session.height;
    return picture;
  }

  async function decodeLayer(layer) {
    const key = layer.segment.id;
    const { segment, material } = layer;
    const [w, h] = decodeSize(material, segment, width, height);
    const want = { path: decodePath(material), width: w, height: h, rate: decodeRate(segment, material, fps), sourceTime: layer.sourceTime };
    let session = sessions.get(key);
    if (!reusable(session, want)) {
      await closeSession(key);
      const opened = await decoder.decodeOpen({ path: want.path, start: want.sourceTime, rate: want.rate, width: w, height: h });
      if (opened.unsupported) return false;
      stats.opened += 1;
      session = { id: opened.id, path: want.path, width: w, height: h, format: opened.format, color: opened.color, rate: want.rate, start: want.sourceTime, index: 0, pending: null, image: null };
      sessions.set(key, session);
    }
    const index = frameIndex(want.sourceTime, session.start, session.rate);
    if (!session.image || index !== session.index) {
      const result = session.pending?.index === index ? await session.pending.promise : await decoder.decodeFrame(session.id, index);
      session.pending = null;
      session.index = index;
      session.image?.close?.();
      session.image = toImage(result, session);
      // Ask for the next picture while this one is being composited.
      if (!segment.freeze) {
        const next = index + PREFETCH_SKIP;
        const promise = decoder.decodeFrame(session.id, next);
        promise.catch(() => {});
        session.pending = { index: next, promise };
      }
    }
    ready.set(key, session.image);
    stats.decoded += 1;
    return true;
  }

  // Element fallback: seek, then copy the picture. requestVideoFrameCallback
  // does not fire in a hidden window, so the copy is what proves it is there.
  async function seekLayers(layers) {
    sources.sync({ layers, audio: [] }, [], { playing: false });
    await Promise.all(layers.map(async (layer) => {
      const entry = sources.videos.get(layer.segment.id);
      if (!entry) return;
      const element = entry.element;
      if (element.readyState < 1) await waitFor(element, "loadedmetadata", 8000);
      const target = Math.min(layer.sourceTime / 1e6, Math.max(0, (element.duration || layer.sourceTime / 1e6) - 0.001));
      if (Math.abs(element.currentTime - target) > 1e-4) element.currentTime = target;
      if (element.seeking) await waitFor(element, "seeked", 5000);
      if (element.readyState < 2) await waitFor(element, "canplay", 2000);
      if (element.readyState >= 2) {
        // Copying one picture waits until the new frame really is there. The
        // element itself is returned: WebGL does not flip ImageBitmaps.
        const probe = await createImageBitmap(element, 0, 0, 1, 1).catch(() => null);
        if (probe) {
          probe.close();
          ready.set(layer.segment.id, element);
        }
      }
      stats.sought += 1;
    }));
  }

  const drop = () => ready.clear();

  provider.settle = async (frame) => {
    drop();
    const layers = mediaLayers(frame);
    const seek = [];
    const waits = [];
    for (const layer of layers) {
      if (layer.material.kind === "image") {
        sources.image(layer.material);
        const image = sources.images.get(layer.material.id);
        if (image && !image.complete) waits.push(waitFor(image, "load", 5000));
        continue;
      }
      const id = layer.segment.id;
      if (decoder && !broken.has(id) && canDecode(layer)) {
        waits.push(decodeLayer(layer).then((ok) => {
          if (ok) return;
          broken.add(id);
          seek.push(layer);
        }, async (error) => {
          console.warn(`Decoder failed for ${layer.material.name}: ${error.message}`);
          broken.add(id);
          await closeSession(id);
          seek.push(layer);
        }));
      } else if (layer.material.kind === "video") {
        seek.push(layer);
      }
    }
    await Promise.all(waits);
    await seekLayers(seek);
    // Decoders of clips that have left the frame are finished with.
    const live = new Set(layers.map((l) => l.segment.id));
    for (const id of [...sessions.keys()]) if (!live.has(id)) closeSession(id);
  };

  provider.elementFor = (layer) => {
    if (layer.material.kind === "image") return sources.image(layer.material);
    return ready.get(layer.segment.id) || null;
  };

  provider.close = async () => {
    drop();
    await Promise.all([...sessions.keys()].map(closeSession));
  };

  provider.stats = stats;
  return provider;
}
