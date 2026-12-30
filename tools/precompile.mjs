// Visits every page of the seeded website and saves the compiled templates in artifacts/compiled-views.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { api, auth, bridge, call } from './lib/host.mjs';

const output = 'artifacts/compiled-views';
const queue = ['/'], seen = new Set(queue);
// Some pages are not linked from anywhere, so ask Umbraco for all of them.
const read = async url => { const r = await call('GET', `${api}/${url}`, auth); if (r.status !== 200) throw new Error(`${url} -> ${r.status}`); return JSON.parse(r.body); };
async function addPages(items) {
  for (const { id, hasChildren } of items) {
    for (const { urlInfos } of await read(`document/urls?id=${id}`)) for (const { url } of urlInfos) if (url) { const { pathname } = new URL(url, 'http://localhost'); if (!seen.has(pathname)) { seen.add(pathname); queue.push(pathname); } }
    if (hasChildren) await addPages((await read(`tree/document/children?parentId=${id}&skip=0&take=100`)).items);
  }
}
await addPages((await read('tree/document/root?skip=0&take=100')).items);
while (queue.length > 0) {
  const url = queue.shift(), page = await call('GET', url);
  if (page.status >= 500 || (url === '/' && page.status !== 200)) { console.log(`FAIL ${url} -> ${page.status}`); process.exit(1); }
  for (const [, link] of page.body.matchAll(/href="(\/[^"#?]*)"/g)) {
    if (!seen.has(link) && !/^\/(media|css|assets|umbraco)\//.test(link) && !/\.\w+$/.test(link)) { seen.add(link); queue.push(link); }
  }
}
await mkdir(output, { recursive: true });
const files = JSON.parse(bridge.ListFiles('/app/umbraco/Data/TEMP/InMemoryAuto/Views'));
for (const [file] of files) await writeFile(path.join(output, path.basename(file)), bridge.ReadFile(file));
console.log(`Compiled ${files.filter(([f]) => f.endsWith('.dll')).length} templates from ${seen.size} pages`);
process.exit(files.length > 0 ? 0 : 1);
