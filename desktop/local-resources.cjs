const { readFile, realpath, stat } = require('node:fs/promises');
const path = require('node:path');

const APP_ORIGIN = 'garden://game';
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "connect-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-src 'none'",
].join('; ');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.task': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function isAppUrl(value) {
  if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'garden:' && url.hostname === 'game' && url.port === ''
      && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function resolveResource(root, value) {
  if (!isAppUrl(value)) return null;
  const rawPath = value.match(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*([^?#]*)/i)?.[1] || '/';
  let decoded;
  try { decoded = decodeURIComponent(rawPath); } catch { return null; }
  if (/[\u0000\\]/.test(decoded) || /%(?:2e|2f|5c|00)/i.test(decoded)) return null;
  const segments = decoded.split('/');
  if (segments.some(segment => segment === '.' || segment === '..')) return null;
  const absoluteRoot = path.resolve(root);
  const target = path.resolve(absoluteRoot, ...(decoded === '/' ? ['index.html'] : segments.filter(Boolean)));
  return isInside(absoluteRoot, target) ? target : null;
}

function responseHeaders(filename) {
  const extension = path.extname(filename).toLowerCase();
  const headers = new Headers({
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
    'Cache-Control': /[/\\]assets[/\\][^/\\]+-[\w-]{8,}\.(?:js|css)$/.test(filename)
      ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  });
  if (extension === '.html') headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  return headers;
}

function errorResponse(status, message, method, additionalHeaders = {}) {
  return new Response(method === 'HEAD' ? null : message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...additionalHeaders },
  });
}

function byteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size === 0) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ([first, last].some(number => number !== null && (!Number.isSafeInteger(number) || number < 0))) return null;
  if (first === null) return last > 0 ? { start: Math.max(0, size - last), end: size - 1 } : null;
  if (first >= size || (last !== null && last < first)) return null;
  return { start: first, end: last === null ? size - 1 : Math.min(last, size - 1) };
}

async function createResourceResponse(root, request) {
  const method = request.method.toUpperCase();
  const filename = resolveResource(root, request.url);
  if (!filename) return errorResponse(403, 'Resource unavailable', method);
  if (method !== 'GET' && method !== 'HEAD') return errorResponse(405, 'Method not allowed', method, { Allow: 'GET, HEAD' });
  try {
    const [actualRoot, actualFile] = await Promise.all([realpath(root), realpath(filename)]);
    if (!isInside(actualRoot, actualFile)) return errorResponse(403, 'Resource unavailable', method);
    const file = await stat(actualFile);
    if (!file.isFile()) return errorResponse(404, 'Resource not found', method);
    const headers = responseHeaders(filename);
    const rangeHeader = request.headers.get('range');
    const range = rangeHeader === null ? null : byteRange(rangeHeader, file.size);
    if (rangeHeader !== null && range === null) {
      return errorResponse(416, 'Range not satisfiable', method, { 'Content-Range': `bytes */${file.size}` });
    }
    const length = range ? range.end - range.start + 1 : file.size;
    headers.set('Content-Length', String(length));
    if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`);
    let body = null;
    if (method !== 'HEAD') {
      const bytes = await readFile(actualFile);
      body = range ? bytes.subarray(range.start, range.end + 1) : bytes;
    }
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return errorResponse(404, 'Resource not found', method);
    if (error.code === 'EACCES' || error.code === 'EPERM') return errorResponse(403, 'Resource unavailable', method);
    return errorResponse(500, 'Resource unavailable', method);
  }
}

function isCameraRequest(permission, details) {
  return permission === 'media' && details !== null && typeof details === 'object'
    && isAppUrl(details.requestingUrl) && Array.isArray(details.mediaTypes)
    && details.mediaTypes.length > 0 && details.mediaTypes.every(type => type === 'video');
}

module.exports = { APP_ORIGIN, CONTENT_SECURITY_POLICY, isAppUrl, resolveResource, createResourceResponse, isCameraRequest };
