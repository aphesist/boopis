import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
export function serve(kitDir, here) {
  const roots = [['/kit/', kitDir], ['/', here]];
  const s = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]);
    for (const [p, d] of roots) { if (!u.startsWith(p)) continue; const f = path.join(d, u.slice(p.length)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) continue;
      res.writeHead(200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream' }); return fs.createReadStream(f).pipe(res); }
    res.writeHead(404); res.end(); });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ s, base: 'http://127.0.0.1:' + s.address().port })));
}
