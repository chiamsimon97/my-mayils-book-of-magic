// Unlocks the album's files on the reader's own device. Without the key from the link they stay scrambled.
const HOME = new URL(self.registration.scope).pathname, BOOK = HOME + 'book/', te = new TextEncoder();
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2', mp3: 'audio/mpeg', mp4: 'video/mp4' };
const db = () => new Promise((ok, no) => { const r = indexedDB.open('book', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (v) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('k', v ? 'readwrite' : 'readonly'), s = t.objectStore('k'), r = v ? s.put(v, 'key') : s.get('key'); t.oncomplete = () => (d.close(), ok(r.result)); t.onerror = () => no(t.error); }); };
let keys = null;
async function make(raw) {
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']), part = (n) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('mayil'), info: te.encode(n) });
  return { file: await crypto.subtle.deriveKey(part('file'), base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']), name: await crypto.subtle.deriveKey(part('name'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']) };
}
const ready = () => (keys ||= store().then((raw) => (raw ? make(raw) : Promise.reject(new Error('no key')))).catch((e) => { keys = null; throw e; }));
async function open(path, k) {
  const id = [...new Uint8Array(await crypto.subtle.sign('HMAC', k.name, te.encode(path)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join(''), r = await fetch(`${HOME}d/${id}`);
  if (!r.ok) return null; const b = new Uint8Array(await r.arrayBuffer()); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: te.encode(path) }, k.file, b.subarray(12)));
}
const last = new Map(); // the video is asked for in pieces: keep it open meanwhile
async function answer(req) {
  const path = decodeURIComponent(new URL(req.url).pathname.slice(BOOK.length)) || 'index.html'; let data = last.get(path);
  if (!data) { let k; try { k = await ready(); } catch { return req.mode === 'navigate' ? Response.redirect(HOME) : new Response('', { status: 403 }); } data = await open(path, k); if (!data) return new Response('', { status: 404 }); if (/\.mp[34]$/.test(path)) { last.clear(); last.set(path, data); } }
  const type = TYPE[path.split('.').pop()] || 'application/octet-stream', m = /^bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || ''), h = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  if (!m) return new Response(data, { headers: { ...h, 'content-length': data.length } });
  const n = data.length, a = m[1] ? +m[1] : Math.max(0, n - +m[2]), z = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1; if (a > z) return new Response('', { status: 416, headers: { 'content-range': `bytes */${n}` } });
  return new Response(data.subarray(a, z + 1), { status: 206, headers: { ...h, 'content-range': `bytes ${a}-${z}/${n}`, 'content-length': z - a + 1 } });
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => { const u = new URL(e.request.url); if (u.origin === location.origin && u.pathname.startsWith(BOOK)) e.respondWith(answer(e.request)); });
// The first page hands over the key and hears back whether it fits.
self.addEventListener('message', (e) => { const say = (v) => e.ports[0]?.postMessage(v); e.waitUntil((async () => { try { const raw = e.data?.key || (await store()); if (!raw) return say('none'); const k = await make(raw), t = await open('hello', k).catch(() => null); if (!t || new TextDecoder().decode(t) !== 'mayil') return say('wrong'); if (e.data?.key) await store(raw); keys = Promise.resolve(k); say('ok'); } catch (x) { say('error ' + x.message); } })()); });
