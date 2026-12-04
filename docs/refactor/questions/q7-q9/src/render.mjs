// node render.mjs [name...]   needs KIT_DIR (the built kit, see build-kit.sh) and TMP_DIR (scratch for frames).
import path from 'node:path';
import { chromium, clip, open, serve, still, OUT } from './lib.mjs';

const JOBS = {
  q7: { page: 'q7.html', w: 780, h: 520, clips: [
    { out: 'q7-colour-fades.mp4', from: 0, to: 6.8 },
    { out: 'q7-colour-fades-slow.mp4', from: 0.25, to: 1.9, slow: 8 }] },
  b7: { page: 'q8-b7.html', w: 1300, h: 420, clips: [
    { out: 'q8-b7-icon-blur.mp4', from: 0.2, to: 2.0 },
    { out: 'q8-b7-icon-blur-slow.mp4', from: 0.4, to: 1.7, slow: 8 }] },
  a2: { page: 'q9-a2.html', w: 1100, h: 420, clips: [
    { out: 'q9-a2-press.mp4', from: 0.2, to: 4.2 },
    { out: 'q9-a2-press-slow.mp4', from: 0.2, to: 1.1, slow: 8 }] },
  a3: { page: 'q9-a3.html', w: 800, h: 420, clips: [
    { out: 'q9-a3-shake.mp4', from: 0.2, to: 1.5 }] },
  b2: { page: 'q8-b2.html', w: 1200, h: 800, stills: ['q8-b2-borders.png'] },
  b3: { page: 'q8-b3.html', w: 1100, h: 800, stills: ['q8-b3-palette.png'] },
  b4: { page: 'q8-b4.html', w: 1000, h: 600, stills: ['q8-b4-gradient.png'] },
  b5: { page: 'q8-b5.html', w: 1100, h: 600, stills: ['q8-b5-icon-stroke.png'] }
};

const { server, base } = await serve(process.env.KIT_DIR);
const browser = await chromium.launch();
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(JOBS)) {
  const j = JOBS[name];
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
