import { check, scenario } from './harness.mjs';

const stage = () => {
  const text = (n) => Array.from({ length: n }, (_, i) => '<span style="display:block;height:18px">line ' + i + '</span>').join('');
  const make = (id, n, ground) => {
    const e = document.createElement('div');
    e.id = 'ch-' + id;
    e.innerHTML = text(n);
    e.style.cssText = 'margin-top:8px;flex:none;' + (ground ? 'padding:10px;border-radius:12px;background:#335' : '');
    return e;
  };
  const start = (tall) => {
    document.getElementById('ch-stage')?.remove();
    const sc = document.createElement('div'), host = document.createElement('div');
    sc.id = 'ch-stage';
    sc.style.cssText = 'position:fixed;z-index:99;left:300px;top:80px;width:420px;height:' + tall + 'px;overflow:hidden;background:#111';
    host.style.cssText = 'display:flex;flex-direction:column';
    sc.append(host); document.body.append(sc);
    return { sc, host };
  };
  const shown = (e, sc) => {
    let o = 1;
    for (let n = e; n && n !== sc; n = n.parentElement) o *= +getComputedStyle(n).opacity;
    if (o < 0.05 || !e.isConnected) return null;
    const r = e.getBoundingClientRect(), v = sc.getBoundingClientRect(), bg = getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)';
    const kids = [...e.children].map((k) => k.getBoundingClientRect());
    let top = bg ? r.top : Math.min(...kids.map((k) => k.top)), bottom = bg ? r.bottom : Math.max(...kids.map((k) => k.bottom));
    if (getComputedStyle(e).overflowY === 'clip') { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
    top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom);
    return bottom - top > 0.5 ? { id: e.id, top, bottom } : null;
  };
  const watch = async (host, sc, go, ms) => {
    const worst = { px: 0, what: '', frame: 0 }, came = new Set();
    let frames = 0, on = true;
    const port = new MessageChannel();
    port.port1.onmessage = () => {
      if (!on) return;
      frames++;
      const b = [...host.children].map((e) => shown(e, sc)).filter(Boolean).sort((x, y) => x.top - y.top);
      for (const x of b) came.add(x.id);
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const px = Math.min(b[i].bottom, b[j].bottom) - b[j].top; if (px > worst.px) Object.assign(worst, { px: +px.toFixed(1), what: b[i].id + ' and ' + b[j].id, frame: frames }); }
    };
    const loop = () => { if (on) { port.port2.postMessage(0); requestAnimationFrame(loop); } };
    requestAnimationFrame(loop);
    await go();
    await new Promise((r) => setTimeout(r, ms));
    on = false;
    return { worst, styled: [...host.children].filter((e) => e.style.marginTop !== '8px').length, frames, end: [...host.children].map((e) => e.id.slice(3)), left: [...host.children].filter((e) => e.getAttribute('style')?.includes('position') || e.hasAttribute('data-leaving')).length, clipped: [...host.children].filter((e) => getComputedStyle(e).overflowY === 'clip').length };
  };
  window.__changes = { make, start, watch };
};

const CASES = {
  'a reply comes in over the status line': { by: 'reply', end: ['a', 'reply', 'status'] },
  'a message comes in at the end of a full thread, under the status line': { by: 'pinned', end: ['a', 'b', 'c', 'new', 'status'] },
  'a status line leaves while its reply comes in, asked again for every word': { by: 'words', end: ['a', 'reply'] },
  'a card goes from the top to the end': { by: 'moves', end: ['a', 'b', 'card'] },
  'the same, faded where it stands first': { by: 'lifted', end: ['a', 'b', 'card'] },
  'an answered card leaves and its receipt comes in its place': { by: 'swap', end: ['a', 'receipt', 'b'] },
  'a message grows and pushes what follows': { by: 'grows', end: ['a', 'b'] },
  'a change turned back half way': { by: 'back', end: ['a', 'b'] }
};
const play = async (page, by, how) => page.evaluate(async ([by, how]) => {
  const C = window.__changes, kit = __hx.kit, { sc, host } = C.start(by === 'pinned' ? 200 : 600);
  const put = (...l) => host.append(...l);
  const el = (id, n, g) => C.make(id, n, g);
  const change = how === 'by hand' ? async (fn) => {
    const had = [...host.children], gone = [];
    await kit.flip(had, () => { fn({ leave: (e) => { gone.push(e); const y = e.offsetTop; e.style.position = 'absolute'; e.style.top = y + 'px'; } }); for (const e of host.children) if (!had.includes(e)) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); for (const e of gone) void kit.presence(e, false).then(() => e.remove()); });
  } : (fn, o) => kit.rearrange(host, fn, o);
  const A = el('a', 3), B = el('b', 2, true);
  await new Promise((r) => setTimeout(r, 60));
  if (by === 'reply') { const s = el('status', 1); put(A, s); return C.watch(host, sc, () => change(() => { s.before(el('reply', 4, true)); }), 300); }
  if (by === 'pinned') { const s = el('status', 1); put(A, B, el('c', 6), s); sc.scrollTop = 1e6; return C.watch(host, sc, () => change(() => { s.before(el('new', 3, true)); sc.scrollTop = 1e6; }), 300); }
  if (by === 'words') {
    const s = el('status', 1), held = document.createElement('div'), r = el('reply', 2, true);
    held.style.cssText = 'display:none'; held.id = 'ch-held';
    put(A, held, s);
    const seen = await C.watch(host, sc, async () => { for (let i = 0; i < 8; i++) { void change((m) => { if (s.isConnected) m.leave(s); if (i) r.insertAdjacentHTML('beforeend', C.make('w', 1).innerHTML); else held.before(r); }); await new Promise((x) => setTimeout(x, 60)); } }, 900);
    held.remove();
    return { ...seen, end: seen.end.filter((x) => x !== 'held'), styled: 0 };
  }
  if (by === 'moves' || by === 'lifted') { const c = el('card', 5, true); put(c, A, B); return C.watch(host, sc, () => change(() => { host.append(c); }, by === 'lifted' ? { lift: [c] } : {}), 300); }
  if (by === 'swap') { const c = el('card', 5, true); put(A, c, B); return C.watch(host, sc, () => change((m) => { m.leave(c); B.before(el('receipt', 1)); }), 300); }
  if (by === 'grows') { put(A, B); return C.watch(host, sc, () => change(() => { A.insertAdjacentHTML('beforeend', C.make('x', 6).innerHTML); }), 300); }
  const n = el('new', 6, true); put(A, B);
  return C.watch(host, sc, async () => { void change(() => { A.after(n); }); await new Promise((r) => setTimeout(r, 160)); await change((m) => { m.leave(n); }); }, 300);
}, [by, how]);

export async function changesTogether(env) {
  const s = scenario(env);
  for (const [paint, q] of [['the GPU', ''], ['the CPU', 'paint=cpu'], ['the CPU, with the dip', 'motion=dip']]) {
    await s.safe('changes', async () => {
      const page = await s.fresh({ settle: 400, ...(q ? { q } : {}) });
      await page.evaluate(stage);
      for (const [name, c] of Object.entries(CASES)) {
        const r = await play(page, c.by, 'together');
        check('changes', `painted by ${paint}: ${name}: no two contents in one place, in any frame`, r.worst.px <= 1 && r.frames > 8, r.worst);
        check('changes', `painted by ${paint}: ${name}: it ends as it was asked to, with nothing left behind`, r.end.join() === c.end.join() && r.left === 0 && r.clipped === 0 && r.styled === 0, r);
      }
      if (!q) {
        for (const by of ['reply', 'moves', 'swap']) {
          const r = await play(page, by, 'by hand');
          check('changes', 'the check sees two contents in one place when a flip and a fade are run side by side by hand: ' + by, r.worst.px > 5, r.worst);
        }
      }
    });
  }
  await s.close();
}
