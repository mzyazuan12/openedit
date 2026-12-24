"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseProbe, needsProxy, streamRotation, rate } = require("../src/main/probe");

const mp4 = {
  streams: [
    { index: 0, codec_name: "h264", codec_type: "video", width: 1920, height: 1080, pix_fmt: "yuv420p", sample_aspect_ratio: "1:1", r_frame_rate: "30000/1001", avg_frame_rate: "30000/1001", duration: "12.012", nb_frames: "360", disposition: { attached_pic: 0 } },
    { index: 1, codec_name: "aac", codec_type: "audio", sample_rate: "48000", channels: 2, duration: "12.000" },
  ],
  format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "12.012000", size: "1234567" },
};

test("parses a normal H.264 mp4", () => {
  const m = parseProbe(mp4, { path: "/clips/a.mp4", size: 99 });
  assert.equal(m.kind, "video");
  assert.equal(m.name, "a.mp4");
  assert.equal(m.duration, 12_012_000);
  assert.equal(m.width, 1920);
  assert.equal(m.height, 1080);
  assert.equal(m.fps, 29.97);
  assert.equal(m.hasAudio, true);
  assert.equal(m.rotation, 0);
  assert.equal(m.size, 99);
  assert.equal(m.sampleRate, 48000);
  assert.equal(m.channels, 2);
  assert.equal(m.needsProxy, false);
  assert.ok(Number.isInteger(m.duration));
});

test("iPhone portrait: display matrix rotation swaps width/height", () => {
  const json = structuredClone(mp4);
  json.streams[0].codec_name = "hevc";
  json.streams[0].side_data_list = [{ side_data_type: "Display Matrix", displaymatrix: "...", rotation: -90 }];
  const m = parseProbe(json, { path: "/x/IMG_0001.MOV" });
  assert.equal(m.rotation, 90);
  assert.equal(m.width, 1080);
  assert.equal(m.height, 1920);
  assert.equal(m.codedWidth, 1920);
  assert.equal(needsProxy(m, "darwin"), false);
  assert.equal(needsProxy(m, "linux"), true);
});

test("rotation from legacy tags and 180/270 normalisation", () => {
  assert.equal(streamRotation({ tags: { rotate: "90" } }), 90);
  assert.equal(streamRotation({ side_data_list: [{ rotation: 90 }] }), 270);
  assert.equal(streamRotation({ side_data_list: [{ rotation: 180 }] }), 180);
  assert.equal(streamRotation({ side_data_list: [{ rotation: -180 }] }), 180);
  assert.equal(streamRotation({}), 0);
});

test("png is an image with zero duration", () => {
  const m = parseProbe(
    { streams: [{ codec_name: "png", codec_type: "video", width: 64, height: 48, r_frame_rate: "25/1", avg_frame_rate: "25/1" }], format: { format_name: "png_pipe", size: "469" } },
    { path: "/i/a.png" }
  );
  assert.equal(m.kind, "image");
  assert.equal(m.duration, 0);
  assert.equal(m.fps, 0);
  assert.equal(m.hasAudio, false);
  assert.equal(m.size, 469);
  assert.equal(m.needsProxy, false);
});

test("jpeg via image2 is an image; animated gif is a video", () => {
  const jpg = parseProbe({ streams: [{ codec_name: "mjpeg", codec_type: "video", width: 4000, height: 3000 }], format: { format_name: "image2" } }, { path: "/a.jpg" });
  assert.equal(jpg.kind, "image");
  const gif = parseProbe(
    { streams: [{ codec_name: "gif", codec_type: "video", width: 300, height: 200, avg_frame_rate: "10/1", duration: "2.5" }], format: { format_name: "gif", duration: "2.5" } },
    { path: "/a.gif" }
  );
  assert.equal(gif.kind, "video");
  assert.equal(gif.duration, 2_500_000);
  assert.equal(gif.needsProxy, true); // Chromium <video> cannot play GIF
});

test("mp3 with cover art is audio", () => {
  const m = parseProbe(
    {
      streams: [
        { codec_name: "mp3", codec_type: "audio", sample_rate: "44100", channels: 2 },
        { codec_name: "mjpeg", codec_type: "video", width: 600, height: 600, disposition: { attached_pic: 1 } },
      ],
      format: { format_name: "mp3", duration: "180.5" },
    },
    { path: "/m/song.mp3" }
  );
  assert.equal(m.kind, "audio");
  assert.equal(m.duration, 180_500_000);
  assert.equal(m.hasAudio, true);
  assert.equal(m.width, 0);
  assert.equal(m.needsProxy, false);
});

test("proxy decisions by codec", () => {
  const base = parseProbe(mp4, { path: "/a.mp4" });
  assert.equal(needsProxy({ ...base, videoCodec: "prores" }), true);
  assert.equal(needsProxy({ ...base, videoCodec: "hevc", pixFmt: "yuv420p10le" }, "darwin"), true);
  assert.equal(needsProxy({ ...base, videoCodec: "h264", pixFmt: "yuv422p" }), true);
  assert.equal(needsProxy({ ...base, videoCodec: "dnxhd" }), true);
  assert.equal(needsProxy({ ...base, videoCodec: "vp9", container: "matroska,webm" }), false);
  assert.equal(needsProxy({ ...base, container: "avi" }), true);
  assert.equal(needsProxy({ ...base, audioCodec: "pcm_mulaw" }), true);
  assert.equal(needsProxy({ ...base, kind: "image" }), false);
});

test("anamorphic sample aspect ratio gives display width", () => {
  const json = structuredClone(mp4);
  Object.assign(json.streams[0], { width: 1440, height: 1080, sample_aspect_ratio: "4:3" });
  const m = parseProbe(json, { path: "/a.mp4" });
  assert.equal(m.width, 1920);
  assert.equal(m.codedWidth, 1440);
});

test("rate parsing and errors", () => {
  assert.equal(rate("24000/1001"), 23.976);
  assert.equal(rate("0/0"), 0);
  assert.equal(rate("25"), 25);
  assert.throws(() => parseProbe({ streams: [{ codec_type: "data" }], format: {} }, { path: "/x.bin" }), /No video or audio/);
});
