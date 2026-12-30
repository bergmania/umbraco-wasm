// Umbraco.AI: connection, profile and a chat completion against a local mock model.
import { auth, call, check, expect, finish } from './lib/host.mjs';
import { REPLY, seen, startMock } from './lib/mock-model.mjs';

await startMock();
const base = '/umbraco/ai/management/api/v1';
const parse = r => { try { return JSON.parse(r.body); } catch { return {}; } };
const idFrom = r => (r.headers.find(h => /^location$/i.test(h[0]))?.[1] ?? '').split('/').pop() || parse(r).id || r.body.replaceAll('"', '');

const providers = parse(check('providers', await call('GET', `${base}/providers`, auth)));
const ids = (providers.items ?? providers).map(p => p.id);
expect('OpenAI and Anthropic are installed', ids.includes('openai') && ids.includes('anthropic'), ids.join());
const models = { openai: ['http://localhost:5190/v1', 'gpt-4o'], anthropic: ['http://localhost:5190', 'claude-sonnet-5-6'] };
for (const [providerId, [endpoint, modelId]] of Object.entries(models)) {
  const connection = check(`${providerId}: create connection`, await call('POST', `${base}/connections`, { ...auth, json: { alias: `mock-${providerId}`, name: 'Mock', providerId, settings: { apiKey: `test-${providerId}`, endpoint } } }), 201);
  const profile = check(`${providerId}: create profile`, await call('POST', `${base}/profiles`, { ...auth, json: { alias: `chat-${providerId}`, name: 'Mock chat', capability: 'Chat', model: { providerId, modelId }, connectionId: idFrom(connection), settings: { $type: 'chat', systemPromptTemplate: 'Be brief.' } } }), 201);
  const chat = check(`${providerId}: chat completion`, await call('POST', `${base}/chat/complete`, { headers: { ...auth.headers, profileIdOrAlias: idFrom(profile) }, json: { messages: [{ role: 'user', content: 'Hi' }] } }));
  expect(`${providerId}: the model reply came back`, chat.body.includes(REPLY), chat.body.slice(0, 500));
  expect(`${providerId}: the key reached the endpoint`, seen.some(r => r.key === `test-${providerId}`), JSON.stringify(seen).slice(0, 400));
}
finish();
