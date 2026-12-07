import { withHelperStorage } from './helper-storage.ts';
import { fallbackHelperStyle } from './helper-style.ts';
import { Uint8ArrayReader, ZipReader } from '@zip.js/zip.js/lib/zip-core-native.js';

export const previewPrefix = '/api/helper-preview/';
const lifetime = 30 * 60_000;
const segment = /^[a-z0-9][a-z0-9_.-]*$/i;
const types = new Map(Object.entries({
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', svg: 'image/svg+xml', txt: 'text/plain', webmanifest: 'application/manifest+json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2',
}));
const encoder = new TextEncoder();
const validPath = (name: string) => name.length <= 512 && name.split('/').every(part => segment.test(part));
const mime = (name: string) => types.get(name.split('.').pop()!.toLowerCase());
type Release = Map<string, Uint8Array<ArrayBuffer>>;
const decoder = new TextDecoder();
const storageUsage = new WeakMap<Release, boolean>();

// Include externally loaded scripts and sibling pages: returning to a page must
// restore the same release's storage even when its HTML only references a script.
function usesWebStorage(files: Release) {
  const cached = storageUsage.get(files);
  if (cached !== undefined) return cached;
  const used = [...files].some(([name, bytes]) =>
    /\.(?:html|m?js)$/i.test(name) && /\b(?:localStorage|sessionStorage)\b/.test(decoder.decode(bytes)));
  storageUsage.set(files, used);
  return used;
}

// Parse only bounded static release data. Each writer enforces the declared
// length during inflation, before any generated content is returned to a visitor.
export async function readRelease(encoded: string): Promise<Release | null> {
  if (encoded.length > 512 * 1024) return null;
  try {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const reader = new ZipReader(new Uint8ArrayReader(bytes), {
      strictness: 'strict', checkCrc32: true, checkOverlappingEntry: true, useWebWorkers: false,
    });
    const files: Release = new Map();
    let total = 0, count = 0;
    try {
      for await (const entry of reader.getEntriesGenerator()) {
        const name = entry.filename;
        const fileType = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (++count > 256 || entry.encrypted || entry.symlink || entry.zip64 ||
            ![0, 8].includes(entry.compressionMethod)) return null;
        if (entry.directory) {
          if (!validPath(name.replace(/\/$/, '')) || entry.uncompressedSize !== 0 ||
              (fileType && fileType !== 0o040000)) return null;
          continue;
        }
        total += entry.uncompressedSize;
        if (!validPath(name) || files.has(name) || (fileType && fileType !== 0o100000) ||
            !Number.isSafeInteger(total) || total > 3 * 1024 * 1024) return null;
        const output = new Uint8Array(entry.uncompressedSize);
        let length = 0;
        await entry.getData(new WritableStream<Uint8Array>({
          write(chunk) {
            output.set(chunk, length);
            length += chunk.byteLength;
          },
        }));
        if (length !== output.byteLength) return null;
        files.set(name, output);
      }
      return files;
    } finally {
      await reader.close();
    }
  } catch {
    return null;
  }
}

async function signingKey(token: string) {
  return crypto.subtle.importKey('raw', encoder.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const signedData = (id: string, expires: number) => encoder.encode('static-preview-v1/' + id + '/' + expires);
export async function createPreviewUrl(id: string, token: string, now: number) {
  const expires = now + lifetime;
  const signature = await crypto.subtle.sign('HMAC', await signingKey(token), signedData(id, expires));
  const hex = Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, '0')).join('');
  return previewPrefix + id + '/' + expires + '.' + hex + '/index.html';
}

export function previewError(status = 404) {
  return new Response('Preview unavailable.', { status, headers: {
    'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'self'",
  } });
}

// Report layout only. The sandbox keeps this document's origin opaque.
const resizeReporter = `<script>(() => {
  const body = document.body;
  if (!body || parent === window) return;
  const target = new URL(location.href).origin;
  let last = 0, pending = false;
  function measure() {
    pending = false;
    const box = body.getBoundingClientRect();
    const bottomMargin = Math.max(0, parseFloat(getComputedStyle(body).marginBottom) || 0);
    const height = Math.ceil(box.top + scrollY + Math.max(box.height, body.scrollHeight) + bottomMargin);
    if (height > 0 && height !== last) {
      last = height;
      parent.postMessage({type: 'helper-content-height', height}, target);
    }
  }
  function schedule() {
    if (!pending) { pending = true; requestAnimationFrame(measure); }
  }
  const observer = new ResizeObserver(schedule);
  observer.observe(body);
  observer.observe(document.documentElement);
  addEventListener('load', schedule);
  schedule();
})();</script>`;

export async function servePreview(request: Request, now: number,
  lookup: (id: string) => { token: string; status: string; zip: string | null } | undefined,
  release: (id: string, zip: string) => Promise<Release | null>) {
  const url = new URL(request.url);
  const match = /^\/api\/helper-preview\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/(\d{13})\.([a-f0-9]{64})\/(.+)$/.exec(url.pathname);
  if (request.method !== 'GET') return previewError(405);
  if (!match || !validPath(match[4])) return previewError();
  const [, id, timestamp, signature, name] = match;
  const type = mime(name), expires = Number(timestamp);
  if (!type || expires <= now || expires > now + lifetime) return previewError();
  const run = lookup(id);
  if (!run || run.status !== 'done' || !run.zip) return previewError();
  const signed = Uint8Array.from(signature.match(/../g)!, s => parseInt(s, 16));
  if (!await crypto.subtle.verify('HMAC', await signingKey(run.token), signed, signedData(id, expires))) return previewError();

  const dest = request.headers.get('Sec-Fetch-Dest');
  const mode = request.headers.get('Sec-Fetch-Mode');
  const origin = request.headers.get('Origin');
  if (request.headers.has('Service-Worker') || request.headers.has('Service-Worker-Navigation-Preload')) return previewError(403);
  if (type === 'text/html') {
    // Links within the opaque frame navigate with Sec-Fetch-Site: cross-site.
    // The browser enforces the actual embedder through frame-ancestors below.
    if (dest !== 'iframe' || mode !== 'navigate') return previewError(403);
  } else {
    // An iframe with an opaque origin loads classic scripts without an Origin
    // header; ES modules send a CORS request with the literal origin "null".
    const localFetch = dest === 'empty' && origin === 'null' && mode === 'cors';
    if ((!localFetch && !['script', 'style', 'image', 'font', 'manifest'].includes(dest ?? '')) ||
        (mode !== 'no-cors' && mode !== 'cors') ||
        (origin !== null && origin !== 'null') ||
        (origin !== 'null' && request.headers.get('Sec-Fetch-Site') !== 'cross-site')) return previewError(403);
  }

  const files = await release(id, run.zip);
  const content = files?.get(name);
  if (!files?.has('index.html') || !content) return previewError();
  const source = url.origin + url.pathname.slice(0, -name.length);
  const policy = [
    'sandbox allow-scripts allow-forms', "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    "frame-ancestors 'self'", "connect-src " + source, "worker-src 'none'", "object-src 'none'",
    "script-src 'unsafe-inline' " + source, "style-src 'unsafe-inline' " + source,
    'img-src ' + source + ' data:', 'font-src ' + source, 'manifest-src ' + source,
  ].join('; ');
  const headers = new Headers({
    'Content-Type': type, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  });
  if (origin === 'null' && mode === 'cors') headers.set('Access-Control-Allow-Origin', 'null');
  if (type === 'text/html') {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    const html = decoder.decode(content);
    const additions = fallbackHelperStyle(html) + resizeReporter;
    if (usesWebStorage(files)) return new Response(withHelperStorage(html + additions), { headers });
    return new Response(new Blob([content, additions]), { headers });
  }
  return new Response(content, { headers });
}
