// Umbraco.AI: connection, profile and a chat completion for every provider, against a local mock model.
import { REPLY, seen, startMock } from './lib/mock-model.mjs';

await startMock();
// Some providers have no endpoint setting, so send every call to an AI service to the mock.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init), url = new URL(request.url);
  if (url.protocol !== 'https:') return realFetch(input, init);
  const body = request.method === 'GET' ? undefined : await request.text();
  return realFetch(`http://localhost:5190/${url.host}${url.pathname}`, { method: request.method, headers: request.headers, body });
};

const { auth, call, check, expect, finish, until } = await import('./lib/host.mjs');
const base = '/umbraco/ai/management/api/v1';
const parse = r => { try { return JSON.parse(r.body); } catch { return {}; } };
const idFrom = r => (r.headers.find(h => /^location$/i.test(h[0]))?.[1] ?? '').split('/').pop();
const chat = (profile, content) => call('POST', `${base}/chat/complete`, { headers: { ...auth.headers, ...(profile ? { profileIdOrAlias: profile } : {}) }, json: { messages: [{ role: 'user', content }] } });

const key = { apiKey: 'test-key' };
const providers = {
  alibaba: key,
  amazon: { region: 'us-east-1', accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
  anthropic: key,
  cloudflare: { accountId: 'test', apiToken: 'test-key' },
  deepseek: key,
  'fireworks-ai': key,
  google: key,
  huggingface: key,
  'microsoft-foundry': { ...key, endpoint: 'https://foundry.example.com' },
  mistral: key,
  moonshot: key,
  openai: key,
  openrouter: key,
  togetherai: key,
  zai: key,
};
const list = parse(check('providers', await call('GET', `${base}/providers`, auth)));
const installed = (list.items ?? list).map(p => p.id);
const missing = [...Object.keys(providers), 'typesafe', 'browser-ai'].filter(id => !installed.includes(id));
expect('every provider is installed', missing.length === 0, missing.join());

for (const [providerId, settings] of Object.entries(providers)) {
  seen.length = 0;
  const connection = check(`${providerId}: create connection`, await call('POST', `${base}/connections`, { ...auth, json: { alias: `mock-${providerId}`, name: 'Mock', providerId, settings } }), 201);
  const profile = check(`${providerId}: create profile`, await call('POST', `${base}/profiles`, { ...auth, json: { alias: `chat-${providerId}`, name: 'Mock chat', capability: 'Chat', model: { providerId, modelId: 'test-model' }, connectionId: idFrom(connection), settings: { $type: 'chat', systemPromptTemplate: 'Be brief.' } } }), 201);
  const answer = check(`${providerId}: chat completion`, await chat(idFrom(profile), 'Hi'));
  expect(`${providerId}: the model reply came back`, answer.body.includes(REPLY), answer.body.slice(0, 500));
  expect(`${providerId}: the key reached the endpoint`, seen.some(r => r.key?.includes('test-key')), JSON.stringify(seen).slice(0, 400));
}

// The browser provider puts the prompt in a queue, and the backoffice page answers it. Play the part of that page.
// No profile is given, because the seed makes this one the default.
const pending = chat(null, 'Hello browser');
const next = await until(() => call('GET', '/umbraco/api/browserai/jobs/next', auth), r => r.status === 200);
const job = parse(check('browser-ai: the prompt is waiting for the page', next));
expect('browser-ai: the page gets the prompt', job.prompt === 'Hello browser', next.body);
check('browser-ai: post the answer', await call('POST', `/umbraco/api/browserai/jobs/${job.id}/result`, { ...auth, json: { result: REPLY } }));
const answer = check('browser-ai: chat completion with the default profile', await pending);
expect('browser-ai: the answer came back', answer.body.includes(REPLY), answer.body.slice(0, 500));
finish();
