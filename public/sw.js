// Keeps a copy of the site's own files, so that the page opens without a connection.
// The books are kept by ui.js. Nothing under /api/ passes through here.
const SHELL = ['/', '/style.css', '/ui.js', '/theme.js', '/books.js', '/changelog.js', '/decor.js', '/review.js', '/manifest.json', '/icon.svg', '/icon-192.png', '/fonts/figtree.woff2', '/fonts/figtree-ext.woff2', '/fonts/antonio.woff2', '/fonts/young-serif.woff2'];
const PATIENCE = 4000; // milliseconds to wait for a bad connection before using the copy

// Replaces the copy only when every file has arrived, so that it never mixes two versions of the site.
async function refresh() {
  const files = await Promise.all(SHELL.map(async (path) => {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return [path, new Response(await res.blob(), { headers: res.headers })];
  }));
  const cache = await caches.open('shell');
  await Promise.all(files.map(([path, res]) => cache.put(path, res)));
}

const copy = async (path) => (await caches.open('shell')).match(path);
const fromCopy = new Set(); // the open pages that came from the copy: their other files come from it too

async function answer(event, path) {
  const kept = await copy(path);
  if (kept && fromCopy.has(event.clientId)) return kept;
  const online = fetch(event.request).then((res) => (res.status >= 500 && kept ? null : res));
  if (!kept) return online;
  const res = await Promise.race([online.catch(() => null), new Promise((done) => setTimeout(done, PATIENCE, null))]);
  if (event.request.mode === 'navigate') {
    if (res) event.waitUntil(refresh().catch(() => { }));
    else fromCopy.add(event.resultingClientId);
  }
  return res ?? kept;
}

addEventListener('install', (event) => event.waitUntil(refresh().then(() => skipWaiting())));
addEventListener('activate', (event) => event.waitUntil(clients.claim()));
addEventListener('fetch', (event) => {
  const { origin, pathname } = new URL(event.request.url);
  if (event.request.method === 'GET' && origin === location.origin && SHELL.includes(pathname)) event.respondWith(answer(event, pathname));
});
