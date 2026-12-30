// Templates and ModelsBuilder: edit, create, break and repair templates, and use generated models.
import { api, auth, bridge, call, check, expect, finish, get } from './lib/host.mjs';
const json = r => { try { return JSON.parse(r.body); } catch { return {}; } };
const timed = async (name, url) => { const t = performance.now(), r = await call('GET', url); console.log(`     ${name}: ${Math.round(performance.now() - t)} ms`); return r; };

const before = check('website before', await timed('first page view', '/'));
const template = json(await get('template search', `${api}/item/template/search?query=home&skip=0&take=10`)).items?.find(t => t.alias === 'home');
const original = json(await get('template', `${api}/template/${template?.id}`));
const save = (name, content, status) => call('PUT', `${api}/template/${template.id}`, { ...auth, json: { name: original.name, alias: original.alias, content } }).then(r => check(name, r, status));

await save('save edited template', `${original.content}\n<b>EDIT-@(20 + 22)</b>`);
expect('website shows the edit at once', check('website after edit', await timed('first compile', '/')).body.includes('EDIT-42'));
await timed('cached', '/');

// The cache of compiled templates must never serve an old page.
const cached = () => JSON.parse(bridge.ListFiles('/app/umbraco/Data/TEMP/InMemoryAuto/Views')).filter(([f]) => f.endsWith('.dll')).length;
const count = cached();
await save('go back to the first version', original.content);
expect('the first version is back', !(await timed('first version', '/')).body.includes('EDIT-42'));
expect('old versions are removed', cached() === count, `${count} -> ${cached()}`);
await save('use a name from the imports', '@inherits UmbracoViewPage\n@{ Layout = null; }\n@(typeof(Marker).Name)');
const imports = '/app/Views/_ViewImports.cshtml', encode = t => new TextEncoder().encode(t), kept = new TextDecoder().decode(bridge.ReadFile(imports));
bridge.WriteFile(imports, encode(`${kept}\n@using Marker = System.Int32`));
expect('imports are used', (await timed('new imports', '/')).body.includes('Int32'));
bridge.WriteFile(imports, encode(`${kept}\n@using Marker = System.Int64`));
expect('changed imports recompile the template', (await timed('changed imports', '/')).body.includes('Int64'));
bridge.WriteFile(imports, encode(kept));

// A strongly typed template, on the model that ModelsBuilder generates.
const typed = '@using Umbraco.Cms.Web.Common.PublishedModels;\n@inherits UmbracoViewPage<Home>\n@{ Layout = null; }\n<p>TYPED @Model.GetType().Name: @Model.Title</p>';
await save('save typed template', typed);
const typedPage = check('website with typed model', await timed('typed template', '/'));
expect('the page uses the generated model', /TYPED Home: \S/.test(typedPage.body), typedPage.body.slice(0, 300));

// A new property on the document type becomes a new property on the model.
const type = json(await get('document type', `${api}/document-type/${json(await get('home type', `${api}/item/document-type/search?query=Home&skip=0&take=10`)).items.find(t => t.name === 'Home').id}`));
const { id: _, ...body } = type;
const tagline = { id: crypto.randomUUID(), alias: 'tagline', name: 'Tagline', sortOrder: 99, description: null, container: type.containers[0] ? { id: type.containers[0].id } : null, dataType: { id: '0cc0eba1-9960-42c9-bf9b-60e150b429ae' }, variesByCulture: false, variesBySegment: false, validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null }, appearance: { labelOnTop: false } };
check('add a property', await call('PUT', `${api}/document-type/${type.id}`, { ...auth, json: { ...body, properties: [...type.properties, tagline] } }));
await save('save template with the new property', typed.replace('@Model.Title', '@Model.Title [@(string.IsNullOrEmpty(Model.Tagline) ? "no tagline" : Model.Tagline)]'));
const extended = check('website after the model change', await timed('rebuilt models', '/'));
expect('the new property compiles', extended.body.includes('[no tagline]'), extended.body.slice(0, 300));

// Layouts, partials and tag helpers.
check('create a partial view', await call('POST', `${api}/partial-view`, { ...auth, json: { name: 'badge.cshtml', parent: null, content: '@inherits Umbraco.Cms.Web.Common.Views.UmbracoViewPage<string>\n<i>BADGE-@Model</i>' } }), 201);
await save('save template with a partial', '@inherits UmbracoViewPage\n@{ Layout = null; }\n<partial name="badge" model="@("ok")" />');
const partial = check('website with a partial', await timed('partial', '/'));
expect('tag helper and partial render', partial.body.includes('BADGE-ok'), partial.body.slice(0, 300));

// A mistake gives an error that names the problem, and saving again repairs the page.
await save('save broken template', '@inherits UmbracoViewPage\n@DoesNotExist');
const broken = await call('GET', '/', { headers: { Accept: 'text/html' } });
expect('a compile error is reported', broken.status === 500 && broken.body.includes('DoesNotExist'), `${broken.status} ${broken.body.slice(0, 200)}`);
await save('restore template', original.content);
const after = check('website restored', await timed('restored', '/'));
expect('the page is the same as before', after.body === before.body);
finish();
