"use strict";
// oe-media:// — serves local files to the renderer with HTTP range support so
// <video>/<audio> can seek. The handler uses only web Request/Response, so it
// runs (and is tested) in plain node as well as in Electron's protocol.handle.

const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");

const SCHEME = "oe-media";
const HOST = "local";

const MIME = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
  ".mkv": "video/x-matroska", ".ogv": "video/ogg", ".avi": "video/x-msvideo",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
  ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".aif": "audio/aiff", ".aiff": "audio/aiff",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".bmp": "image/bmp", ".svg": "image/svg+xml", ".avif": "image/avif",
  ".tif": "image/tiff", ".tiff": "image/tiff", ".json": "application/json",
  ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2",
};

function mimeFor(file) {
  return MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
}

// Same function is inlined in preload.js (sandboxed preloads cannot require local files).
function fileUrl(filePath) {
  return `${SCHEME}://${HOST}/${encodeURIComponent(String(filePath))}`;
}

function pathFromUrl(url) {
  const u = new URL(url);
  if (u.protocol !== `${SCHEME}:`) throw new Error(`Not an ${SCHEME} URL`);
  return decodeURIComponent(u.pathname.replace(/^\/+/, ""));
}

// Parses a single-range "Range" header. Returns null (no/unsupported range → full body),
// { start, end } inclusive, or "invalid" (→ 416).
function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=\s*(\d*)\s*-\s*(\d*)\s*(,.*)?$/i.exec(String(header).trim());
  if (!m) return null;
  const [, a, b] = m;
  if (a === "" && b === "") return "invalid";
  let start;
  let end;
  if (a === "") {
    const suffix = Number(b);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

async function handleMediaRequest(request) {
  let file;
  try {
    file = pathFromUrl(request.url);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  let stat;
  try {
    stat = await fs.promises.stat(file);
    if (!stat.isFile()) throw new Error("not a file");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const size = stat.size;
  const headers = {
    "Content-Type": mimeFor(file),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    "Last-Modified": stat.mtime.toUTCString(),
    "Access-Control-Allow-Origin": "*",
  };
  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : size - 1;
  const length = size === 0 ? 0 : end - start + 1;
  headers["Content-Length"] = String(length);
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  const status = range ? 206 : 200;
  if (request.method === "HEAD" || length === 0) return new Response(null, { status, headers });
  const body = Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(body, { status, headers });
}

// Must be called before app "ready".
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
    },
  ]);
}

function handleScheme(protocol) {
  protocol.handle(SCHEME, handleMediaRequest);
}

module.exports = { SCHEME, fileUrl, pathFromUrl, parseRange, mimeFor, handleMediaRequest, registerScheme, handleScheme };
