// Forwards to the static server, but gives a new sw.js on every request and answers unknown addresses with HTML, as Cloudflare does.
import http from 'node:http';
let n = 0; const log = [];
http.createServer(async (q, s) => {
  if (q.url === '/__log') return s.end(JSON.stringify(log.splice(0)));
  const r = await fetch('http://localhost:5180' + q.url, { headers: { accept: q.headers.accept ?? '*/*' } });
  let body = Buffer.from(await r.arrayBuffer()), status = r.status, type = r.headers.get('content-type');
  if (q.url === '/sw.js') { body = Buffer.concat([body, Buffer.from(`\n// ${++n}`)]); log.push('sw ' + n); }
  if (status === 404) { status = 200; type = 'text/html'; body = Buffer.from('<!doctype html>'); if (/[0-9a-f]{40}/.test(q.url)) log.push('direct'); }
  s.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' }).end(body);
}).listen(5181, '127.0.0.1');
