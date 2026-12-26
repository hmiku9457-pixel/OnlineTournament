const CACHE_NAME = 'online-tournament-shell-__RELEASE__';
const files = /* PRECACHE */ [];
const scope = self.registration.scope;
const allowed = new Set(files.map(file => new URL(file, scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(
    [...allowed].map(url => new Request(url, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('online-tournament-shell-') && key !== CACHE_NAME)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
// A sign-in navigation can finish between activation and the initial claim.
// Reattach only the already active worker. Never force a waiting update live.
self.addEventListener('message', event => {
  if (event.data === 'claim-tournament-page') event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope) || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  const index = new URL('index.html', scope).href;
  const nav = request.mode === 'navigate' && [scope, index].includes(url.origin + url.pathname)
    && [...url.searchParams.keys()].every(k => k === 'online' || k === 'workspace');
  const key = nav ? index : request.url;
  if (!allowed.has(key)) return;
  event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(key)) || fetch(request)));
});
