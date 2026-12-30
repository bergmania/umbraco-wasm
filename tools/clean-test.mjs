// The Clean starter kit: every page renders, with the assets and media it links to.
import { call, check, expect, finish } from './lib/host.mjs';
const timed = async url => { const t = performance.now(), r = await call('GET', url); return [r, Math.round(performance.now() - t)]; };
let home;
for (const url of ['/', '/features/', '/about/', '/blog/', '/blog/youtube-tutorials/', '/contact/', '/authors/', '/search/?q=umbraco', '/']) {
  const [r, ms] = await timed(url);
  check(`${url} (${ms} ms)`, r);
  home ??= r;
}
const local = [...new Set([...home.body.matchAll(/(?:href|src)="(\/(?:assets|css|media)\/[^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&')))];
expect('the home page links assets and media', local.length > 5, String(local.length));
// Clean links to a favicon.png that the package does not contain.
let bad = 0;
for (const url of local.filter(u => !u.startsWith('/media/favicon.png'))) { const [r] = await timed(url); if (r.status !== 200) { bad++; check(url, r); } }
expect('every linked file loads', bad === 0);
const blog = await call('GET', '/blog/');
const image = blog.body.match(/src="(\/media\/[^"]+\?[^"]+)"/)?.[1].replaceAll('&amp;', '&') ?? blog.body.match(/url\('?(\/media\/[^')]+)/)?.[1].replaceAll('&amp;', '&');
check(`a resized image ${image?.slice(0, 40)}`, await call('GET', image ?? '/missing'));
finish();
