// node render.mjs   needs KIT_DIR (the built kit, see build-kit.sh) and TMP_DIR (scratch for frames).
import path from 'node:path';
import { chromium, clip, open, serve, still, OUT } from './lib.mjs';

const JOBS = [
  { page: 'q9-shake.html', w: 840, h: 420, clips: [
    { out: 'q9-shake.mp4', from: 0.3, to: 1.5 },
    { out: 'q9-shake-slow.mp4', from: 0.4, to: 1.3, slow: 4 }] },
  { page: 'strip.html', w: 1440, h: 330, stills: ['q9-shake-strip.png'] }
];

const { server, base } = await serve(process.env.KIT_DIR);
const browser = await chromium.launch();
for (const j of JOBS) {
  for (const c of j.clips ?? []) {
    const { p, ctx } = await open(browser, base, j.page, { width: j.w, height: j.h });
    await clip(p, { crf: 26, ...c, out: path.join(OUT, c.out), tmp: process.env.TMP_DIR });
    await ctx.close();
  }
  for (const s of j.stills ?? []) {
    const { p, ctx } = await open(browser, base, j.page, { width: j.w, height: j.h });
    await still(p, path.join(OUT, s));
    await ctx.close();
  }
}
await browser.close(); server.close();
