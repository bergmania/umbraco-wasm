// Persists changed server files in IndexedDB. Each save is one transaction, so a crash never leaves a partial state.
export const NAME = 'umbraco-wasm-clean';

function wrap(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function open() {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('files');
    request.result.createObjectStore('meta');
  };
  return wrap(request);
}

export async function load(db) {
  const tx = db.transaction(['files', 'meta']);
  const [paths, contents, cookies] = await Promise.all([
    wrap(tx.objectStore('files').getAllKeys()),
    wrap(tx.objectStore('files').getAll()),
    wrap(tx.objectStore('meta').get('cookies')),
  ]);
  return { files: paths.map((path, i) => [path, contents[i]]), cookies: cookies ?? [] };
}

export function save(db, { changed, removed, cookies }) {
  const tx = db.transaction(['files', 'meta'], 'readwrite', { durability: 'strict' });
  for (const [path, content] of changed) tx.objectStore('files').put(content, path);
  for (const path of removed) tx.objectStore('files').delete(path);
  tx.objectStore('meta').put(cookies, 'cookies');
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
