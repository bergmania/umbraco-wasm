// Boots the host in Node and runs a few requests. Usage: node tools/node-harness.mjs [path ...]
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dist = path.resolve('artifacts/dist');
const { dotnet } = await import(pathToFileURL(path.join(dist, '_framework/dotnet.js')));
const t0 = Date.now(); const lap = m => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const { getAssemblyExports, setModuleImports, runMain } = await dotnet.create();
const pending = new Map();
setModuleImports('bridge', {
  responseStart: (id, status, headers) => Object.assign(pending.get(id), { status, headers: JSON.parse(headers), chunks: [] }),
  responseChunk: (id, view) => pending.get(id).chunks.push(Buffer.from(view.slice())),
  responseEnd: (id, error) => { const r = pending.get(id); r.resolve({ status: r.status, headers: r.headers, error, body: Buffer.concat(r.chunks ?? []).toString() }); },
});
await runMain();
const { UmbracoWasm: { Bridge } } = await getAssemblyExports('UmbracoWasm.dll');
lap('runtime ready');
for (const f of JSON.parse(await readFile(`${dist}/__host/vfs.json`))) Bridge.WriteFile(`/app/${f}`, new Uint8Array(await readFile(`${dist}/__host/vfs/${f}`)));
const watchdog = setTimeout(() => { lap('TIMEOUT'); process.exit(2); }, 55000);
try { await Bridge.StartAsync('http://localhost:5180'); } catch (e) { lap('BOOT FAILED ' + String(e.message).slice(0, 300)); process.exit(1); }
lap('Umbraco started');
let next = 0;
for (const url of process.argv.slice(2)) {
  const id = ++next;
  const r = await new Promise(resolve => { pending.set(id, { resolve }); Bridge.HandleAsync(id, 'GET', 'http://localhost:5180' + url, '[["Accept","*/*"]]', new Uint8Array()); });
  lap(`${url} -> ${r.status} ${r.error ?? ''} ${r.body.length}b ${r.body.slice(0, 160).replace(/\s+/g, ' ')}`);
}
clearTimeout(watchdog); process.exit(0);
