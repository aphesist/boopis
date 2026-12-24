import { EDGE_VARIANTS } from './edge-variants.mjs';
const staticOrbs = `(() => { const s = (o) => o.setAttribute('static', ''); document.querySelectorAll('orb-avatar').forEach(s);
  new MutationObserver((m) => { for (const r of m) for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'ORB-AVATAR') s(n); n.querySelectorAll && n.querySelectorAll('orb-avatar').forEach(s); } }).observe(document.documentElement, { childList: true, subtree: true });
  new MutationObserver((m) => { for (const r of m) if (r.target.tagName === 'ORB-AVATAR' && !r.target.hasAttribute('static')) s(r.target); }).observe(document.documentElement, { attributes: true, attributeFilter: ['static'], subtree: true }); })();`;
const staticWhere = (cond) => `(() => { const want = (o) => ${cond}; const s = (o) => { if (want(o)) o.setAttribute('static', ''); }; document.querySelectorAll('orb-avatar').forEach(s);
  new MutationObserver((m) => { for (const r of m) { if (r.type === 'attributes') s(r.target); else for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'ORB-AVATAR') s(n); n.querySelectorAll && n.querySelectorAll('orb-avatar').forEach(s); } } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['static'] }); })();`;
const noResnap = `(() => { const raf = window.requestAnimationFrame; let target = null, catching = false;
  window.requestAnimationFrame = function (cb) { if (catching && !target) target = cb; return cb === target ? 1e9 : raf.call(window, cb); };
  const tryCatch = (n) => { catching = true; window.__hx.squircle.resnap(); catching = false; if (!target && n > 0) setTimeout(() => tryCatch(n - 1), 60); };
  tryCatch(40); window.__noResnap = () => !!target; })();`;
const restingOrbs = `(() => { const pose = { reaction: 'pose', 'idle-motion': 'off', mode: 'drift' };
  const s = (o) => { for (const k in pose) if (o.getAttribute(k) !== pose[k]) o.setAttribute(k, pose[k]); };
  const all = () => document.querySelectorAll('orb-avatar').forEach(s); all();
  new MutationObserver(all).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: Object.keys(pose) }); })();`;
export const VARIANTS = {
  baseline: {},
  'orbs-hidden': { css: 'orb-avatar { display: none !important; }' },
  'orbs-static': { js: staticOrbs },
  'orbs-rest': { js: restingOrbs },
  'orbs-q0': { js: 'OrbAvatar.quality = 0;' },
  'orbs-q2': { js: 'OrbAvatar.quality = 2;' },
  'orbs-dock-only': { js: staticWhere("!o.closest('#hx-dock')") },
  'orbs-not-dock': { js: staticWhere("!!o.closest('#hx-dock')") },
  'orbs-sync-q2': { js: "OrbAvatar.quality = 2; document.querySelectorAll('orb-avatar').forEach((o) => { o._slot = 0; });" },
  'no-squircle-clip': { css: '[data-sq-on] { clip-path: none !important; } [data-sq-on]::before, [data-sq-on]::after { clip-path: none !important; }' },
  'no-stage-clip': { css: '.dk-stage { clip-path: none !important; }' },
  'no-dock-slab': { css: '.dk-shape { display: none !important; }' },
  'no-box-shadow': { css: '*, *::before, *::after { box-shadow: none !important; }' },
  'no-mask': { css: '* { -webkit-mask-image: none !important; mask-image: none !important; }' },
  'no-mask+orbs-hidden': { css: '* { -webkit-mask-image: none !important; mask-image: none !important; } orb-avatar { display: none !important; }' },
  'no-transitions': { css: '*, *::before, *::after { transition: none !important; }' },
  'no-dock': { css: '#hx-dock { display: none !important; }' },
  'no-resnap': { js: noResnap },
  'page-abs': { css: '.k7-dialog__frame > .k7-sframe__scroller { position: absolute !important; inset: 0 !important; }' },
  'page-plain': { js: "new MutationObserver(() => { for (const e of document.querySelectorAll('.k7-dialog__page.ui-scroll')) { e.classList.remove('ui-scroll'); e.style.overflowY = 'auto'; } }).observe(document.documentElement, { childList: true, subtree: true });" },
  'no-side-frames': { css: '.hx-list, .hx-rail { display: none !important; }' },
  'no-chat-frame': { css: '.ss-frame { display: none !important; }' },
  'no-frame-radius': { css: '.k7-sframe { border-radius: 0 !important; }' },
  'no-edges': { css: '.k7-sframe__edges { display: none !important; }' },
  'no-sb-alpha': { css: ':where(.ui-scroll, .k7-field__input, .k7-composer__text), :where(.ui-scroll) > * { --sb-a: 1 !important; }' },
  'slow-panel': { js: "document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#hx-btn-title')) { const t = performance.now(); while (performance.now() - t < 30); } }, true);" },
  'slow-row': { js: "document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.k7-lrow')) { const t = performance.now(); while (performance.now() - t < 30); } }, true);" },
  'slow-row-long': { js: "document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.k7-lrow')) { const t = performance.now(); while (performance.now() - t < 60); } }, true);" },
  ...EDGE_VARIANTS
};
