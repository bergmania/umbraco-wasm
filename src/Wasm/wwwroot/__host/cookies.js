// Service workers can't read or write cookies, so the host keeps its own jar.
export class CookieJar {
  constructor(entries = []) { this.entries = entries; }

  header(path) {
    const now = Date.now();
    this.entries = this.entries.filter(c => c.expires === null || c.expires > now);
    return this.entries
      .filter(c => path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`))
      .map(c => `${c.name}=${c.value}`).join('; ');
  }

  // Returns true when the jar changed.
  store(setCookie) {
    const [pair, ...attributes] = setCookie.split(';').map(part => part.trim());
    const split = pair.indexOf('=');
    const cookie = { name: pair.slice(0, split), value: pair.slice(split + 1), path: '/', expires: null };
    let maxAge = null;
    for (const attribute of attributes) {
      const [key, ...rest] = attribute.split('=');
      const value = rest.join('=');
      if (/^path$/i.test(key) && value.startsWith('/')) cookie.path = value;
      if (/^expires$/i.test(key)) cookie.expires = Date.parse(value);
      if (/^max-age$/i.test(key)) maxAge = Number(value);
    }
    if (maxAge !== null) cookie.expires = Date.now() + maxAge * 1000;
    this.entries = this.entries.filter(c => c.name !== cookie.name || c.path !== cookie.path);
    if (cookie.expires === null || cookie.expires > Date.now()) this.entries.push(cookie);
    return true;
  }
}
