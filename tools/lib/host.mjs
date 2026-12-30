// Boots the WebAssembly host under Node (or targets a native site) and logs in.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { CookieJar } from '../../src/Wasm/wwwroot/__host/cookies.js';
const dist = path.resolve('artifacts/dist'), origin = process.env.TARGET ?? 'http://localhost:5180';
// .NET probes for streaming uploads with new Request(''), which resolves against the page URL in a browser.
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest { constructor(input, init) { super(input === '' ? origin : input, init); } };
const jar = new CookieJar();
let failures = 0;
export let call;
export let bridge;
if (process.env.TARGET) {
  // Run the same checks against a native site, to tell WebAssembly bugs from Umbraco behavior.
  call = async (method, url, { json, form, headers = {} } = {}) => {
    const u = new URL(url, origin), cookie = jar.header(u.pathname);
    const r = await fetch(u, { method, redirect: 'manual', headers: { Accept: '*/*', Origin: origin, ...(json ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined });
    for (const c of r.headers.getSetCookie()) jar.store(c);
    return { status: r.status, headers: [...r.headers], body: await r.text() };
  };
} else {
const { dotnet } = await import(pathToFileURL(path.join(dist, '_framework/dotnet.js')));
  const { getAssemblyExports, setModuleImports, runMain } = await dotnet.withEnvironmentVariables({ LOG_LEVEL: process.env.LOG_LEVEL ?? 'Warning' }).create();
  const pending = new Map();
  let next = 0;
  setModuleImports('bridge', {
    responseStart: (id, status, headers) => { const r = pending.get(id); r.status = status; r.headers = JSON.parse(headers); for (const [k, v] of r.headers) if (/^set-cookie$/i.test(k)) jar.store(v); },
    responseChunk: (id, view) => pending.get(id).chunks.push(Buffer.from(view.slice())),
    responseEnd: (id, error) => { const r = pending.get(id); r.resolve({ status: r.status, headers: r.headers, error, body: Buffer.concat(r.chunks).toString() }); },
  });
  await runMain();
  const { UmbracoWasm: { Bridge } } = await getAssemblyExports('UmbracoWasm.dll');
  bridge = Bridge;
  // OLD_DATABASE starts the host the way a returning visitor does: with a database from an earlier build.
  for (const f of JSON.parse(await readFile(`${dist}/__host/vfs.json`))) Bridge.WriteFile(`/app/${f}`, new Uint8Array(await readFile(process.env.OLD_DATABASE && f.endsWith('/Umbraco.sqlite.db') ? process.env.OLD_DATABASE : `${dist}/__host/vfs/${f}`)));
  setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 58000);
  await Bridge.StartAsync(origin);
  call = (method, url, { json, form, headers = {} } = {}) => new Promise(resolve => {
    const id = ++next, u = new URL(url, origin);
    const all = Object.entries({ Accept: '*/*', Origin: origin, ...(json ? { 'Content-Type': 'application/json' } : form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers });
    const cookie = jar.header(u.pathname); if (cookie) all.push(['Cookie', cookie]);
    const body = json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : '';
    pending.set(id, { resolve, chunks: [] });
    Bridge.HandleAsync(id, method, u.href, JSON.stringify(all), new TextEncoder().encode(body));
  });
}
export const check = (name, r, status = 200) => { const ok = r.status === status && !r.error; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} -> ${r.status}${ok ? '' : ' ' + r.body.slice(0, 700)}`); return r; };
export const api = '/umbraco/management/api/v1';
const admin = JSON.parse(await readFile('seed/demo-login.json'));

check('login', await call('POST', `${api}/security/back-office/login`, { json: { username: admin.email, password: admin.password } }));
const verifier = randomBytes(32).toString('base64url');
const redirect = `${origin}/umbraco/oauth_complete`;
const query = new URLSearchParams({ client_id: 'umbraco-back-office', redirect_uri: redirect, response_type: 'code', scope: 'offline_access', state: 'x', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
const authorize = check('authorize', await call('GET', `${api}/security/back-office/authorize?${query}`), 302);
const code = new URL(authorize.headers?.find(h => /^location$/i.test(h[0]))?.[1] ?? '/', origin).searchParams.get('code');
const token = check('token', await call('POST', `${api}/security/back-office/token`, { form: { grant_type: 'authorization_code', client_id: 'umbraco-back-office', redirect_uri: redirect, code, code_verifier: verifier } }));
let bearer = '[redacted]'; try { bearer = JSON.parse(token.body).access_token; } catch {}
export const auth = { headers: { Authorization: `Bearer ${bearer}` } };
export const get = async (name, url) => check(name, await call('GET', url, auth));

export const expect = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`); };
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function until(read, done, ms = 15000) { const end = Date.now() + ms; let value; do { value = await read(); if (done(value)) break; await wait(300); } while (Date.now() < end); return value; }
export function finish() { console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); process.exit(failures ? 1 : 0); }
