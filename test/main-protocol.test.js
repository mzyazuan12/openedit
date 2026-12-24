"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fileUrl, pathFromUrl, parseRange, handleMediaRequest, mimeFor } = require("../src/main/protocol");

test("fileUrl round-trips awkward paths", () => {
  for (const p of ["/Users/me/My Movies/clip #1 (final)?.mov", "/tmp/日本語/動画.mp4", "C:\\Users\\me\\a b.mp4", "/a/%20b.mp4"]) {
    const url = fileUrl(p);
    assert.match(url, /^oe-media:\/\/local\//);
    assert.equal(pathFromUrl(url), p);
    assert.equal(pathFromUrl(`${url}?v=123`), p);
  }
});

test("preload fileUrl matches main fileUrl", () => {
  const src = fs.readFileSync(path.join(__dirname, "../src/main/preload.js"), "utf8");
  const body = /function fileUrl\(filePath\) \{([\s\S]*?)\n\}/.exec(src)[1];
  const preloadFileUrl = new Function("filePath", body);
  assert.equal(preloadFileUrl("/a b/c.mp4"), fileUrl("/a b/c.mp4"));
});

test("parseRange", () => {
  assert.equal(parseRange(null, 100), null);
  assert.deepEqual(parseRange("bytes=0-", 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=10-19", 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange("bytes=90-500", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-500", 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=0-1, 5-6", 100), { start: 0, end: 1 });
  assert.equal(parseRange("bytes=100-", 100), "invalid");
  assert.equal(parseRange("bytes=20-10", 100), "invalid");
  assert.equal(parseRange("bytes=-", 100), "invalid");
  assert.equal(parseRange("items=0-1", 100), null);
});

test("handler serves full, partial, HEAD, 416 and 404", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oe-proto-"));
  const file = path.join(dir, "a clip.mp4");
  const data = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
  fs.writeFileSync(file, data);
  try {
    let res = await handleMediaRequest(new Request(fileUrl(file)));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);

    res = await handleMediaRequest(new Request(fileUrl(file), { headers: { Range: "bytes=100-199" } }));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 100-199/1000");
    assert.equal(res.headers.get("content-length"), "100");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), data.subarray(100, 200));

    res = await handleMediaRequest(new Request(fileUrl(file), { method: "HEAD" }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-length"), "1000");

    res = await handleMediaRequest(new Request(fileUrl(file), { headers: { Range: "bytes=5000-" } }));
    assert.equal(res.status, 416);
    assert.equal(res.headers.get("content-range"), "bytes */1000");

    res = await handleMediaRequest(new Request(fileUrl(path.join(dir, "missing.mp4"))));
    assert.equal(res.status, 404);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mime types", () => {
  assert.equal(mimeFor("/a/B.MOV"), "video/quicktime");
  assert.equal(mimeFor("/a/b.jpg"), "image/jpeg");
  assert.equal(mimeFor("/a/b.xyz"), "application/octet-stream");
});
