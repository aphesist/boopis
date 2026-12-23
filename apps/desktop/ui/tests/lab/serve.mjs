import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const UI_ROOT = resolve(HERE, '..', '..');
const FRAMES = join(UI_ROOT, 'tests', 'fixtures', 'frames');
export const BOARDS = resolve(UI_ROOT, '..', '..', '..', 'docs', 'design', 'v7', 'boards', 'src');
const ORB = join(UI_ROOT, 'vendor', 'orb-avatar.min.js');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.map': 'application/json', '.md': 'text/plain' };
export const typeOf = (file) => TYPES[extname(file)] || 'application/octet-stream';

/** resolve a lab route to [status, content-type, body]; null when the route is not the lab's */
export function labRoute(rawUrl) {
  const path = decodeURIComponent((rawUrl || '/').split('?')[0]);
  const file = (base, rest) => {
    const f = normalize(join(base, rest));
    if (!f.startsWith(base)) return [403, 'text/plain', 'forbidden'];
    let g = f;
    if (existsSync(g) && statSync(g).isDirectory()) g = join(g, 'index.html');
    if (!existsSync(g)) return [404, 'text/plain', 'not found'];
    return [200, typeOf(g), readFileSync(g)];
  };
  if (path.startsWith('/__frames/')) return file(FRAMES, path.slice('/__frames/'.length));
  if (/^\/__boards\/(k02\/|onboarding\/)?lib\/orb-avatar[^/]*\.js$/.test(path)) return [200, 'text/javascript', readFileSync(ORB)];
  /* a later board's own source (K02: the Bots sidebar with the main bot at 44): the files it changed, the rest the boards' */
  if (path.startsWith('/__boards/k02/')) { const rest = path.slice('/__boards/k02/'.length), g = [join(BOARDS + '-k02', rest), join(BOARDS, rest)].map((f) => normalize(f)).find((f) => f.startsWith(BOARDS) && existsSync(f) && statSync(f).isFile()); return g ? [200, typeOf(g), readFileSync(g)] : [404, 'text/plain', 'not found']; }
  /* the onboarding boards (round 3, the O-* screens): their own files, the rest the boards' */
  if (path.startsWith('/__boards/onboarding/')) { const rest = path.slice('/__boards/onboarding/'.length), g = [join(BOARDS + '-onboarding', rest), join(BOARDS, rest)].map((f) => normalize(f)).find((f) => (f.startsWith(BOARDS + '-onboarding') || f.startsWith(BOARDS + '/')) && existsSync(f) && statSync(f).isFile()); return g ? [200, typeOf(g), readFileSync(g)] : [404, 'text/plain', 'not found']; }
  if (path.startsWith('/__boards/')) { const g = normalize(join(BOARDS, path.slice('/__boards/'.length))); return !g.startsWith(BOARDS) ? [403, 'text/plain', 'forbidden'] : existsSync(g) && statSync(g).isFile() ? [200, typeOf(g), readFileSync(g)] : [404, 'text/plain', 'not found']; }
  return null;
}

/** connect-style middleware for Vite's dev server */
export function labMiddleware(req, res, next) {
  const r = labRoute(req.url);
  if (!r) { next(); return; }
  res.writeHead(r[0], { 'content-type': r[1], 'cache-control': 'no-store' });
  res.end(r[2]);
}
