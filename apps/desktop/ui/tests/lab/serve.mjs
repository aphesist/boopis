import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insideOf } from '../inside.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const UI_ROOT = resolve(HERE, '..', '..');
const FRAMES = join(UI_ROOT, 'tests', 'fixtures', 'frames');
export const BOARDS = resolve(UI_ROOT, '..', '..', '..', 'docs', 'design', 'v7', 'boards', 'src');
const ORB = join(UI_ROOT, 'vendor', 'orb-avatar.min.js');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.map': 'application/json', '.md': 'text/plain' };
export const typeOf = (file) => TYPES[extname(file)] || 'application/octet-stream';

export function labRoute(rawUrl) {
  const path = decodeURIComponent((rawUrl || '/').split('?')[0]);
  const isFile = (f) => f !== null && existsSync(f) && statSync(f).isFile();
  const boardOf = (own, rest) => {
    const g = [BOARDS + own, BOARDS].map((base) => insideOf(base, rest)).find(isFile);
    return g ? [200, typeOf(g), readFileSync(g)] : [404, 'text/plain', 'not found'];
  };
  const file = (base, rest) => {
    const f = insideOf(base, rest);
    if (!f) return [403, 'text/plain', 'forbidden'];
    let g = f;
    if (existsSync(g) && statSync(g).isDirectory()) g = join(g, 'index.html');
    if (!existsSync(g)) return [404, 'text/plain', 'not found'];
    return [200, typeOf(g), readFileSync(g)];
  };
  if (path.startsWith('/__frames/')) return file(FRAMES, path.slice('/__frames/'.length));
  if (/^\/__boards\/(k02\/|onboarding\/)?lib\/orb-avatar[^/]*\.js$/.test(path)) return [200, 'text/javascript', readFileSync(ORB)];
  if (path.startsWith('/__boards/k02/')) return boardOf('-k02', path.slice('/__boards/k02/'.length));
  if (path.startsWith('/__boards/onboarding/')) return boardOf('-onboarding', path.slice('/__boards/onboarding/'.length));
  if (path.startsWith('/__boards/')) { const g = insideOf(BOARDS, path.slice('/__boards/'.length)); return !g ? [403, 'text/plain', 'forbidden'] : isFile(g) ? [200, typeOf(g), readFileSync(g)] : [404, 'text/plain', 'not found']; }
  return null;
}

export function labMiddleware(req, res, next) {
  const r = labRoute(req.url);
  if (!r) { next(); return; }
  res.writeHead(r[0], { 'content-type': r[1], 'cache-control': 'no-store' });
  res.end(r[2]);
}
