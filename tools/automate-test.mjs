// Umbraco.Automate: an automation that reacts to "Content Saved" and writes a property with a script step in between.
import { api, auth, call, check, expect, finish, until } from './lib/host.mjs';

const base = '/umbraco/automate/management/api/v1';
const parse = r => { try { return JSON.parse(r.body); } catch { return {}; } };
const idFrom = r => (r.headers.find(h => /^location$/i.test(h[0]))?.[1] ?? '').split('/').pop() || parse(r).id;

const groups = parse(check('user groups', await call('GET', `${api}/user-group?skip=0&take=50`, auth))).items;
const admins = groups.find(g => g.alias === 'admin').id;
const user = check('create API user', await call('POST', `${api}/user`, { ...auth, json: { email: 'automation@example.test', userName: 'automation@example.test', name: 'Automation', userGroupIds: [{ id: admins }], kind: 'Api' } }), 201);
const workspace = check('create workspace', await call('POST', `${base}/workspaces`, { ...auth, json: { alias: 'demo', name: 'Demo', serviceAccountKey: idFrom(user), userGroups: [admins] } }), 201);

const script = crypto.randomUUID(), log = crypto.randomUUID(), trigger = '00000000-0000-0000-0000-000000000000';
const automation = check('create automation', await call('POST', `${base}/automations`, { ...auth, json: {
  alias: 'onSave', name: 'On save', workspaceId: idFrom(workspace),
  trigger: { triggerAlias: 'umbracoAutomate.contentSaved', settings: {} },
  steps: [
    { id: script, actionAlias: 'umbracoAutomate.setVariable', name: 'Set variable', alias: 'greeting', settings: { name: 'greeting', value: 'Hello from WebAssembly' } },
    { id: log, actionAlias: 'umbracoAutomate.logMessage', name: 'Log', alias: 'log', settings: { message: 'Automation ran', logLevel: 'Warning' } },
  ],
  connections: [{ sourceStepId: trigger, targetStepId: script }, { sourceStepId: script, targetStepId: log }],
} }), 201);
const id = idFrom(automation);
check('publish automation', await call('POST', `${base}/automations/${id}/publish`, auth));

const root = parse(await call('GET', `${api}/tree/document/root?skip=0&take=1`, auth)).items[0].id;
const document = parse(await call('GET', `${api}/document/${root}`, auth));
check('save content', await call('PUT', `${api}/document/${root}`, { ...auth, json: { values: document.values.map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value })), variants: document.variants.map(({ name, culture, segment }) => ({ name, culture, segment })), template: document.template } }));

const runs = await until(async () => parse(await call('GET', `${base}/automations/${id}/runs?skip=0&take=10`, auth)), r => r.items?.some(i => /complete|succe|fail/i.test(String(i.status))), 25000);
expect('the automation ran and completed', runs.items?.some(i => /complete|succe/i.test(String(i.status))), JSON.stringify(runs).slice(0, 800));
finish();
