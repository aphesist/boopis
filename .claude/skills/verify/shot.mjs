import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = resolve(fileURLToPath(import.meta.url), '../../../../apps/desktop/ui');
const { chromium } = createRequire(join(ui, 'package.json'))('playwright');
const [out = 'shot.png', query = '', size = '1440x900', ...clicks] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' };

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    const body = await readFile(join(ui, 'dist-e2e', path.endsWith('/') ? path + 'index.html' : path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${server.address().port}/index.html${query}`);
await page.waitForTimeout(2000);
for (const text of clicks) {
  await page.getByText(text, { exact: true }).first().click({ timeout: 5000 });
  await page.waitForTimeout(800);
}
await page.screenshot({ path: out });
await browser.close();
server.close();
console.log(`${out}\nconsole errors: ${errors.length ? '\n' + errors.join('\n') : 'none'}`);
process.exit(errors.length ? 1 : 0);
