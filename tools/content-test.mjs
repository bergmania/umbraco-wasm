// Content: edit, publish, render and search. Extra arguments are fetched and printed.
import { api, auth, call, check, expect, finish, get, wait } from './lib/host.mjs';

await get('current user', `${api}/user/current`);
await get('server information', `${api}/server/information`);
const root = JSON.parse((await get('document tree', `${api}/tree/document/root?skip=0&take=10`)).body || '{}');
const homeId = root.items?.[0]?.id;
const home = JSON.parse((await get('document', `${api}/document/${homeId}`)).body || '{}');
expect('home has a title', home.values?.some(v => v.alias === 'title'), JSON.stringify(home.values?.map(v => v.alias)));
home.values = home.values.map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value: alias === 'title' ? 'Edited in WebAssembly' : value }));
check('update document', await call('PUT', `${api}/document/${homeId}`, { ...auth, json: { values: home.values, variants: home.variants.map(({ name, culture, segment }) => ({ name, culture, segment })), template: home.template } }));
check('publish document', await call('PUT', `${api}/document/${homeId}/publish`, { ...auth, json: { publishSchedules: [{ culture: null }] } }));
const site = check('website', await call('GET', '/'));
expect('website shows the edit', site.body.includes('Edited in WebAssembly'));
const find = async q => JSON.parse((await get(`search ${q}`, `${api}/item/document/search?query=${q}&skip=0&take=10`)).body || '{}').total ?? 0;
await new Promise(r => setTimeout(r, 1500));
expect('search finds a seeded page', await find('About') > 0);
// Enough saves to force Lucene to merge segments.
for (let i = 0; i < 25; i++) {
  const saved = await call('PUT', `${api}/document/${homeId}`, { ...auth, json: { values: home.values, variants: [{ name: `Renamed${i}`, culture: null, segment: null }], template: home.template } });
  if (saved.status !== 200) check(`save ${i}`, saved);
  await new Promise(r => setTimeout(r, 60));
}
await new Promise(r => setTimeout(r, 1500));
expect('search finds the last rename after merges', await find('Renamed24') === 1);
await get('manifests', `${api}/manifest/manifest`);
for (const url of process.argv.slice(2)) { const r = await call('GET', url, auth); console.log('GET', url, r.status, r.body.slice(0, 6000)); }
finish();
