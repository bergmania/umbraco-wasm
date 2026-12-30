// Runs the .NET runtime and Umbraco in a dedicated web worker.
import { dotnet } from '/_framework/dotnet.js';
import { CookieJar } from './cookies.js';
import * as storage from './storage.js';

const ROOT = '/app/';
// Everything a user can change at runtime. The rest is restored from the static server on every start.
const PERSISTED = ['umbraco/Data', 'Views', 'wwwroot/media', 'wwwroot/css', 'wwwroot/scripts'];
const SAVE_INTERVAL = 2000;

// Anthropic only accepts calls from a browser when this header is present.
const browserFetch = self.fetch;
self.fetch = (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input, self.location.href);
  if (url.origin !== 'https://api.anthropic.com') return browserFetch(input, init);
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('anthropic-dangerous-direct-browser-access', 'true');
  return browserFetch(input, { ...init, headers });
};

const requests = new Map();
let nextId = 1;
let bridge, db, jar;
let saved = new Map();
let cookiesDirty = false;
let saving = null;
const report = (type, detail) => self.postMessage({ type, elapsed: Math.round(performance.now()), ...detail });

function isPersisted(path) { return PERSISTED.some(p => path.startsWith(`${ROOT}${p}/`)); }

// Compiled models are kept, because building them slows down the start.
function snapshot() {
  const files = new Map();
  for (const directory of PERSISTED) {
    for (const [path, size, ticks] of JSON.parse(bridge.ListFiles(ROOT + directory))) {
      if ((!path.includes('/Data/TEMP/') || path.includes('/Data/TEMP/InMemoryAuto/')) && !path.endsWith('-shm')) files.set(path, `${size}:${ticks}`);
    }
  }
  return files;
}

async function persist() {
  if (saving) return saving;
  const current = snapshot();
  // A rollback journal means a write transaction is open. Try again on the next tick.
  if ([...current.keys()].some(path => path.endsWith('-journal'))) return;
  const changed = [...current].filter(([path, stamp]) => saved.get(path) !== stamp).map(([path]) => [path, bridge.ReadFile(path)]);
  const removed = [...saved.keys()].filter(path => !current.has(path));
  if (changed.length === 0 && removed.length === 0 && !cookiesDirty) return;
  cookiesDirty = false;
  saving = storage.save(db, { changed, removed, cookies: jar.entries })
    .then(() => { saved = current; report('saved', { files: changed.length }); })
    .catch(error => { cookiesDirty = true; report('save-failed', { message: String(error) }); })
    .finally(() => { saving = null; });
  return saving;
}

const imports = {
  responseStart(id, status, headersJson) {
    const request = requests.get(id);
    const headers = [];
    for (const [name, value] of JSON.parse(headersJson)) {
      if (/^set-cookie$/i.test(name)) cookiesDirty = jar.store(value);
      else if (!/^(content-length|transfer-encoding|connection)$/i.test(name)) headers.push([name, value]);
    }
    request.port.postMessage({ type: 'start', id: request.id, status, headers });
  },
  responseChunk(id, view) {
    const request = requests.get(id);
    const chunk = view.slice();
    request.port.postMessage({ type: 'chunk', id: request.id, chunk }, [chunk.buffer]);
  },
  responseEnd(id, error) {
    const request = requests.get(id);
    requests.delete(id);
    request.port.postMessage({ type: 'end', id: request.id, error });
  },
};

function onRequest(port, { data }) {
  if (data.type === 'abort') {
    for (const [id, request] of requests) if (request.id === data.id) bridge.Abort(id);
    return;
  }
  const id = nextId++;
  requests.set(id, { port, id: data.id });
  const cookie = jar.header(new URL(data.url).pathname);
  const headers = cookie ? [...data.headers, ['Cookie', cookie]] : data.headers;
  bridge.HandleAsync(id, data.method, data.url, JSON.stringify(headers), new Uint8Array(data.body)).catch(error => {
    if (requests.has(id)) imports.responseEnd(id, String(error));
  });
}

self.onmessage = async ({ data, ports }) => {
  if (data.type === 'port') ports[0].onmessage = message => onRequest(ports[0], message);
  if (data.type === 'reset') {
    clearInterval(timer);
    await saving;
    db.close();
    const request = indexedDB.deleteDatabase(storage.NAME);
    // The first version of this demo used another name.
    indexedDB.deleteDatabase('umbraco-wasm');
    request.onsuccess = () => report('reset-done');
    request.onerror = () => report('failed', { message: 'Could not delete the stored data.' });
  }
};

// A short network failure must not stop the start.
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      throw new Error(`status ${response.status}`);
    } catch (error) {
      if (attempt === 4) throw new Error(`Could not download ${url} (${error.message}). Check that the server is running, then reload.`);
      await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }
}

let timer;
async function start() {
  report('progress', { step: 'runtime', message: 'Loading .NET into your browser' });
  const { getAssemblyExports, setModuleImports, runMain } = await dotnet.withModuleConfig({
    onDownloadResourceProgress: (loaded, total) => report('progress', { step: 'runtime', loaded, total }),
  }).create();
  setModuleImports('bridge', imports);
  await runMain();
  bridge = (await getAssemblyExports('UmbracoWasm.dll')).UmbracoWasm.Bridge;

  db = await storage.open();
  const stored = await storage.load(db);
  jar = new CookieJar(stored.cookies);
  const restored = stored.files.length > 0;
  report('progress', { step: 'files', message: restored ? 'Bringing back your site' : 'Setting up your own copy of the site' });
  const seed = JSON.parse(new TextDecoder().decode(await download('/__host/vfs.json')));
  // Compiled templates belong to the build, so a returning visitor needs the new ones after an update.
  await Promise.all(seed.filter(file => !restored || !isPersisted(ROOT + file) || file.includes('/InMemoryAuto/Views/')).map(async file => {
    bridge.WriteFile(ROOT + file, await download(`/__host/vfs/${file.split('/').map(encodeURIComponent).join('/')}`));
  }));
  for (const [path, content] of stored.files) bridge.WriteFile(path, content);

  report('progress', { step: 'umbraco', message: 'Starting Umbraco. This takes a few seconds.' });
  await bridge.StartAsync(self.location.origin);
  await persist();
  timer = setInterval(persist, SAVE_INTERVAL);
  report('ready', { restored });
}

// Two hosts must never share one database, so only one tab may run it.
// Wait briefly, because the previous worker still holds the lock right after a reload.
navigator.locks.request('umbraco-wasm-host', { signal: AbortSignal.timeout(5000) }, () =>
  start().then(() => new Promise(() => {}), error => report('failed', { message: String(error?.message ?? error) })),
).catch(() => report('failed', { message: 'Umbraco is already running in another tab.' }));
