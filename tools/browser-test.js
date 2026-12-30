// Playwright snippet: full user journey in a real browser. Needs tools/serve.mjs and tools/lib/mock-model.mjs running.
async (page) => {
  const result = {}, errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.text().includes('Exception')) errors.push(m.text().slice(0, 200)); });
  const external = new Set(), anthropic = [];
  page.context().on('request', r => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== 'localhost') external.add(u.origin); });
  // Answer Anthropic locally, so the test proves the browser header without contacting the real API.
  await page.context().route('https://api.anthropic.com/**', route => {
    anthropic.push(route.request().headers()['anthropic-dangerous-direct-browser-access'] ?? 'missing');
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [{ type: 'text', text: 'Hello from the mock model' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  // The first visit shows a button when Umbraco is ready.
  const ready = async () => {
    await page.waitForFunction(() => !document.getElementById('frame').hidden || !document.getElementById('start').hidden, null, { timeout: 40000 });
    if (await page.locator('#open').isVisible()) await page.locator('#open').click();
    await page.waitForFunction(() => !document.getElementById('frame').hidden);
  };
  const frame = () => page.frames().find(f => f !== page.mainFrame());
  // Start without data from an earlier run.
  await page.goto('http://localhost:5180/__host/storage.js');
  await page.evaluate(async () => { for (const { name } of await indexedDB.databases()) await new Promise((done, fail) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = done; setTimeout(fail, 10000, new Error('Another tab uses the database. Close the browser and try again.')); }); });
  // An unknown address on the first visit opens Umbraco too.
  await page.goto('http://localhost:5180/umbraco'); await page.waitForURL('**/__host/**'); await ready();
  const f = page.frameLocator('#frame');
  await f.locator('#demo-login [data-password]').waitFor({ timeout: 30000 });
  result.topBar = await page.locator('header').count();
  // The form is filled in, so signing in takes one click.
  await f.locator('#demo-login').screenshot({ path: 'artifacts/login-box.png' }); await page.screenshot({ path: 'artifacts/login.png' });
  await f.locator('input[name=password]').press('Enter');
  await f.getByText('Recycle Bin').first().waitFor({ timeout: 30000 });
  result.login = true;

  Object.assign(result, await frame().evaluate(async () => {
    const h = { Authorization: 'Bearer [redacted]' }, out = {};
    const call = async (method, url, body) => { const r = await fetch(url, { method, headers: { ...h, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof FormData ? body : body && JSON.stringify(body) }); const text = await r.text(); let json; try { json = JSON.parse(text); } catch {} return { status: r.status, id: r.headers.get('Umb-Generated-Resource') ?? r.headers.get('Location')?.split('/').pop(), json, text }; };
    const api = '/umbraco/management/api/v1', ai = '/umbraco/ai/management/api/v1';
    const canvas = new OffscreenCanvas(400, 300); const c = canvas.getContext('2d'); c.fillStyle = '#283a97'; c.fillRect(0, 0, 400, 300);
    const form = new FormData(), temp = crypto.randomUUID(), media = crypto.randomUUID();
    form.append('Id', temp); form.append('File', await canvas.convertToBlob({ type: 'image/png' }), 'blue.png');
    out.upload = (await call('POST', `${api}/temporary-file`, form)).status;
    const created = await call('POST', `${api}/media`, { id: media, mediaType: { id: 'cc07b313-0843-4aa8-bbda-871c8da728c8' }, parent: null, values: [{ alias: 'umbracoFile', value: { temporaryFileId: temp } }], variants: [{ name: 'Blue', culture: null, segment: null }] });
    out.media = created.status === 201 ? 201 : created.text.slice(0, 300);
    const urls = await call('GET', `${api}/media/urls?id=${media}`); const src = urls.json?.[0]?.urlInfos?.[0]?.url; out.mediaUrl = src;
    if (src) { const local = new URL(src, location.origin).pathname; const image = await fetch(`${local}`); out.image = [image.status, image.headers.get('Content-Type')]; 
      const thumb = await call('GET', `${api}/imaging/resize/urls?id=${media}&height=100&width=100&mode=Crop`); const t = thumb.json?.[0]?.urlInfos?.[0]?.url; if (t) { const r = await fetch(t); const b = r.ok && await createImageBitmap(await r.blob()); out.thumbnail = [r.status, b && b.width, b && b.height]; } }
    const conn = await call('POST', `${ai}/connections`, { alias: 'mock', name: 'Mock', providerId: 'openai', settings: { apiKey: 'test-key', endpoint: 'http://localhost:5190/v1' } });
    const prof = await call('POST', `${ai}/profiles`, { alias: 'mockChat', name: 'Mock chat', capability: 'Chat', model: { providerId: 'openai', modelId: 'gpt-4o' }, connectionId: conn.id, settings: { $type: 'chat' } });
    h.profileIdOrAlias = prof.id;
    const chat = await call('POST', `${ai}/chat/complete`, { messages: [{ role: 'user', content: 'Hi' }] }); out.chat = [chat.status, chat.text.includes('Hello from the mock model')];
    const claude = await call('POST', `${ai}/connections`, { alias: 'claude', name: 'Claude', providerId: 'anthropic', settings: { apiKey: 'test-key', endpoint: 'https://api.anthropic.com' } });
    h.profileIdOrAlias = (await call('POST', `${ai}/profiles`, { alias: 'claudeChat', name: 'Claude chat', capability: 'Chat', model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-6' }, connectionId: claude.id, settings: { $type: 'chat' } })).id;
    const reply = await call('POST', `${ai}/chat/complete`, { messages: [{ role: 'user', content: 'Hi' }] }); out.claude = [reply.status, reply.text.includes('Hello from the mock model')];
    delete h.profileIdOrAlias;

    const automate = '/umbraco/automate/management/api/v1';
    const admins = (await call('GET', `${api}/user-group?skip=0&take=50`)).json.items.find(g => g.alias === 'admin').id;
    const user = await call('POST', `${api}/user`, { email: 'automation@example.test', userName: 'automation@example.test', name: 'Automation', userGroupIds: [{ id: admins }], kind: 'Api' });
    const workspace = await call('POST', `${automate}/workspaces`, { alias: 'demo', name: 'Demo', serviceAccountKey: user.id, userGroups: [admins] });
    const step = crypto.randomUUID();
    const automation = await call('POST', `${automate}/automations`, { alias: 'onSave', name: 'On save', workspaceId: workspace.id, trigger: { triggerAlias: 'umbracoAutomate.contentSaved', settings: {} }, steps: [{ id: step, actionAlias: 'umbracoAutomate.logMessage', name: 'Log', alias: 'log', settings: { message: 'Automation ran', logLevel: 'Information' } }], connections: [{ sourceStepId: '00000000-0000-0000-0000-000000000000', targetStepId: step }] });
    await call('POST', `${automate}/automations/${automation.id}/publish`);
    const root = (await call('GET', `${api}/tree/document/root?skip=0&take=1`)).json.items[0].id, doc = (await call('GET', `${api}/document/${root}`)).json;
    await call('PUT', `${api}/document/${root}`, { values: doc.values.map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value })), variants: doc.variants.map(({ name, culture, segment }) => ({ name, culture, segment })), template: doc.template });
    for (let i = 0; i < 40 && !/complete|succe/i.test(String(out.run)); i++) { await new Promise(r => setTimeout(r, 300)); out.run = (await call('GET', `${automate}/automations/${automation.id}/runs?skip=0&take=5`)).json?.items?.[0]?.status; }
    out.automation = automation.id;
    return out;
  }));
  result.anthropicHeader = anthropic;
  await page.waitForTimeout(5000);
  await page.reload(); await ready();
  await f.getByText('Recycle Bin').first().waitFor({ timeout: 30000 });
  result.afterReload = await frame().evaluate(async ({ mediaUrl: src, automation }) => {
    const h = { Authorization: 'Bearer [redacted]' };
    const m = await (await fetch('/umbraco/management/api/v1/tree/media/root?skip=0&take=10', { headers: h })).json();
    const c = await (await fetch('/umbraco/ai/management/api/v1/connections?skip=0&take=10', { headers: h })).json();
    return { media: m.items.map(i => i.variants?.[0]?.name ?? i.name), connections: c.items.map(i => i.alias), automation: (await fetch(`/umbraco/automate/management/api/v1/automations/${automation}`, { headers: h })).status, runs: (await (await fetch(`/umbraco/automate/management/api/v1/automations/${automation}/runs?skip=0&take=5`, { headers: h })).json()).items.length, imageFile: src && (await fetch(new URL(src, location.origin).pathname)).status };
  }, result);

  const h1 = async scope => { await scope.locator('h1').first().waitFor({ timeout: 40000 }); return (await scope.locator('h1').first().textContent()).trim(); };
  // The shell reloads while the website is open in a second tab.
  const second = await page.context().newPage();
  await second.goto('http://localhost:5180/about/'); result.about = await h1(second);
  await page.reload(); await second.waitForTimeout(300);
  await second.goto('http://localhost:5180/'); result.secondTabAfterShellReload = await h1(second);
  await second.screenshot({ path: 'artifacts/website.png' });
  await second.close(); await ready();
  // The frame is about:blank for a moment, and that document has no service worker.
  await page.waitForFunction(() => document.getElementById('frame').contentDocument?.URL.startsWith('http'));

  // The browser stops the service worker, which drops its port to the host.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('ServiceWorker.enable'); await cdp.send('ServiceWorker.stopAllWorkers');
  await page.waitForTimeout(500);
  result.afterWorkerStop = await frame().evaluate(() => Promise.all(Array.from({ length: 6 }, () => fetch('/umbraco/management/api/v1/server/status').then(r => r.status, () => 'failed'))));

  // Typing an address in the tab that runs Umbraco opens it inside a new shell.
  await page.goto('http://localhost:5180/about/'); await ready();
  result.typedAddress = [new URL(page.url()).pathname, await h1(f)];
  await page.goto('http://localhost:5180/umbraco'); await ready();
  await f.getByText('Recycle Bin').first().waitFor({ timeout: 30000 });
  result.typedBackoffice = new URL(page.url()).pathname;

  await frame().goto('http://localhost:5180/umbraco/login');
  await f.locator('#demo-login [data-reset]').click(); await f.locator('#demo-login [data-reset]').click();
  await page.waitForTimeout(1500); await ready();
  await f.locator('#demo-login').waitFor({ timeout: 30000 });
  result.resetShowsLogin = true;
  result.external = [...external];
  result.errors = [...new Set(errors)].filter(e => !/^\s+at |^---/.test(e)).slice(0, 12);
  return result;
}
