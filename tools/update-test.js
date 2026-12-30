// Playwright snippet: Umbraco still opens when a new build replaces the service worker. Needs tools/serve.mjs and tools/lib/update-server.mjs running.
async (page) => {
  const context = await page.context().browser().newContext(); const out = [], b = 'http://localhost:5181';
  try {
    const p = await context.newPage(); const f = p.frameLocator('#frame');
    const log = async () => { const l = await (await context.request.get(b + '/__log')).json(); return { sw: l.filter(x => x !== 'direct').length, direct: l.filter(x => x === 'direct').length }; };
    await log();
    for (let i = 0; i < 6; i++) {
      if (i === 0) { await p.goto(b + '/umbraco'); await p.waitForURL('**/__host/**'); }
      else {
        // Leave requests behind that the host never answers.
        await p.frames().find(x => x !== p.mainFrame()).evaluate(() => { for (let n = 0; n < 40; n++) fetch('/about/?n=' + n).catch(() => {}); });
        await p.reload();
      }
      if (i === 0) await p.locator('#open').click({ timeout: 25000 });
      await p.waitForFunction(() => !document.getElementById('frame').hidden, null, { timeout: 25000 });
      const seen = await f.locator('#demo-login').waitFor({ timeout: 6000 }).then(() => 'login', () => 'BLANK');
      out.push([seen, await log()]);
      if (seen !== 'login') throw new Error('The page stayed blank after an update: ' + JSON.stringify(out));
    }
    return out;
  } finally { await context.close(); }
}
