/* Q-11: a code block (the kit's Well) scrolled sideways, before (masked ends) beside after (a straight cut), Chromium, 2x.
   Run from apps/desktop/ui: node ../../../docs/refactor/evidence/p3-scroll/src/code-still.mjs DIST_BEFORE */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium, ROOT, serve, V6 } from '../../../../../apps/desktop/ui/tests/lib.mjs';
const OUT = join(import.meta.dirname, '..'), TMP = process.env.P3_TMP || '/tmp';
const fonts = join(ROOT, 'node_modules', '@fontsource');
const dists = { before: process.argv[2], after: join(ROOT, 'dist-e2e') };
const b = await chromium.launch();
for (const [k, d] of Object.entries(dists)) {
  const srv = await serve({ '/': d, '/v6/': V6, '/__fonts/': fonts });
  const p = await (await b.newContext({ viewport: { width: 900, height: 300 }, deviceScaleFactor: 2 })).newPage();
  await p.goto(srv.origin + '/index.html'); await p.waitForFunction(() => window.__hx && document.querySelector('#hx-dock .k7-dock__row')); await p.waitForTimeout(800);
  await p.evaluate(async () => {
    const text = 'const total = items.reduce((sum, item) => sum + item.cents * item.quantity, 0) + shipping.cents + taxes.reduce((a, t) => a + t.cents, 0); // the rounding happens once, at the edge';
    const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;z-index:99999;background:var(--bg-2);padding:40px 60px';
    h.innerHTML = window.__hx.kit.html.well({ kind: 'code', text, path: 'src/billing/total.ts' }); document.body.append(h);
    const pre = h.querySelector('.k7-well__pre'); await new Promise((r) => setTimeout(r, 300)); pre.scrollLeft = 220; await new Promise((r) => setTimeout(r, 600));
  });
  await p.screenshot({ path: join(TMP, 'code-' + k + '.png'), clip: { x: 0, y: 20, width: 900, height: 160 } });
  await srv.close();
}
await b.close();
execFileSync('/usr/bin/python3.12', ['-c', `
from PIL import Image, ImageDraw, ImageFont
a, b = Image.open('${join(TMP, 'code-before.png')}').convert('RGB'), Image.open('${join(TMP, 'code-after.png')}').convert('RGB')
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
c = Image.new('RGB', (a.width, 2 * a.height + 120), (40, 40, 40)); d = ImageDraw.Draw(c)
d.text((12, 8), 'before (2cfe1a3a): both ends fade under a mask', fill=(235, 235, 235), font=f); c.paste(a, (0, 40))
d.text((12, a.height + 52), 'after: a straight cut at both ends', fill=(235, 235, 235), font=f); c.paste(b, (0, a.height + 84))
c.save('${join(OUT, 'code-block-before-after.png')}', optimize=True)`]);
