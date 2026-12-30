// Routes same-origin requests to the Umbraco host running in the shell page's web worker.
// Static files and the shell itself still come from the static file server.
const SHELL = '/__host/';
let port = null;
let portOwner = null;
let leavingAt = 0;
let shellLoadedAt = 0;
let portWaiters = [];
let staticFiles = null;
let nextId = 1;
const responses = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('message', event => {
  // On a reload this message can arrive after the new shell started to load.
  if (event.data?.type === 'leaving' && event.source.id === portOwner && Date.now() - shellLoadedAt > 1000) leavingAt = Date.now();
  if (event.data?.type !== 'port') return;
  leavingAt = 0;
  // Requests sent to a shell that is gone would never be answered. The same shell still answers on its old port,
  // and it sends a port for every request that was waiting for one.
  if (event.source.id !== portOwner) failPending();
  port = event.ports[0];
  portOwner = event.source.id;
  port.onmessage = onHostMessage;
  for (const waiter of portWaiters.splice(0)) waiter(port);
});

function failPending() {
  for (const [id, entry] of responses) {
    responses.delete(id);
    const error = new Error('The Umbraco host restarted.');
    if (entry.controller) entry.controller.error(error);
    else entry.fail(error);
  }
}

function onHostMessage({ data }) {
  const entry = responses.get(data.id);
  if (!entry) return;
  if (data.type === 'start') entry.start(data);
  else if (data.type === 'chunk') entry.controller?.enqueue(data.chunk);
  else if (data.type === 'end') {
    responses.delete(data.id);
    if (!entry.controller) entry.fail?.(new Error(data.error ?? 'The host closed the response.'));
    else if (data.error) entry.controller.error(new Error(data.error));
    else entry.controller.close();
  }
}

// The browser stops idle service workers, which drops the port. Ask the shell for a new one.
async function getPort() {
  if (port && await self.clients.get(portOwner)) return port;
  if (port) { port = null; failPending(); }
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const shells = windows.filter(c => new URL(c.url).pathname === SHELL);
  if (shells.length === 0) return null;
  const ready = new Promise(resolve => portWaiters.push(resolve));
  for (const shell of shells) shell.postMessage({ type: 'need-port' });
  return Promise.race([ready, new Promise(resolve => setTimeout(resolve, 60000, null))]);
}

async function isStatic(path) {
  staticFiles ??= fetch('/__host/static.json').then(r => r.json()).then(list => new Set(list));
  return (await staticFiles).has(path);
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // A new shell is loading, so nobody is leaving anymore. It can come from a newer build with other static files.
  if (url.pathname === SHELL && event.request.mode === 'navigate') { leavingAt = 0; shellLoadedAt = Date.now(); staticFiles = null; }
  if (url.pathname.startsWith(SHELL) || url.pathname.startsWith('/_framework/') || url.pathname === '/sw.js') return;
  event.respondWith(handle(event.request, url));
});

// Only a navigation can come from another site: this worker never sees other requests from pages it doesn't control.
// The host would treat a form posted from another site as the visitor's own, so refuse it.
function isForeignPost(request) {
  if (request.mode !== 'navigate' || request.method === 'GET' || request.method === 'HEAD') return false;
  return !URL.canParse(request.referrer) || new URL(request.referrer).origin !== self.location.origin;
}

async function handle(request, url) {
  if (isForeignPost(request)) return new Response('Forms from other sites are not accepted.', { status: 403 });
  if (request.method === 'GET' || request.method === 'HEAD') {
    // The backoffice adds a cache-busting hash segment to its asset URLs.
    const path = decodeURIComponent(url.pathname).replace(/^\/umbraco\/backoffice\/[0-9a-f]{40}\//, '/umbraco/backoffice/');
    if (await isStatic(path)) return fetch(path);
  }

  const inShell = () => Response.redirect(`${SHELL}?go=${encodeURIComponent(url.pathname + url.search)}`, 302);
  // Someone typed an address in the tab that runs the host. Open the page inside a new shell.
  if (request.mode === 'navigate' && request.destination === 'document') {
    // The message from the shell can arrive just after this request.
    await new Promise(resolve => setTimeout(resolve, 80));
    if (Date.now() - leavingAt < 2000) return inShell();
  }

  const host = await getPort();
  if (!host) {
    return request.mode === 'navigate'
      ? inShell()
      : new Response('The Umbraco host is not running.', { status: 503 });
  }

  const id = `${self.crypto.randomUUID()}-${nextId++}`;
  const headers = [...request.headers];
  if (request.method !== 'GET' && request.method !== 'HEAD') headers.push(['Origin', url.origin]);
  if (request.referrer?.startsWith('http')) headers.push(['Referer', request.referrer]);
  headers.push(['User-Agent', self.navigator.userAgent]);
  const body = await request.arrayBuffer();

  return new Promise((resolve, reject) => {
    const entry = { controller: null, fail: reject };
    entry.start = ({ status, headers: responseHeaders }) => {
      const stream = new ReadableStream({
        start(controller) { entry.controller = controller; },
        cancel() { responses.delete(id); host.postMessage({ type: 'abort', id }); },
      });
      const empty = status === 204 || status === 205 || status === 304 || request.method === 'HEAD';
      resolve(new Response(empty ? null : stream, { status, headers: responseHeaders }));
    };
    responses.set(id, entry);
    request.signal?.addEventListener('abort', () => {
      host.postMessage({ type: 'abort', id });
      reject(new DOMException('Aborted', 'AbortError'));
    });
    host.postMessage({ type: 'request', id, method: request.method, url: url.href, headers, body }, [body]);
  });
}
