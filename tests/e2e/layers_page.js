window.__top = () => {
  const over = [...document.querySelectorAll('.k7-menu[data-floating], .k7-pop, .k7-notice[data-floating]')].filter((n) => n.classList.contains('is-in')).pop();
  if (over) return over;
  const pal = document.getElementById('hx-palette');
  if (pal && !pal.hidden) return pal.querySelector('.k7-cpal') || pal;
  const bare = [...document.querySelectorAll('.k7-dialog')].filter((n) => !n.closest('dialog') && n.getClientRects().length && !n.closest('.bt-new')).pop();
  if (bare) return bare;
  const d = [...document.querySelectorAll('dialog[open]:not([data-leaving])')].pop();
  return d ? d.querySelector('.k7-dialog') || d : null;
};
window.__name = (n) => !n ? null : (n.getAttribute('aria-label') || n.querySelector('.k7-dialog__title, .k7-menu__head')?.textContent || n.id || n.className).trim().slice(0, 60);
window.__judge = () => {
  const n = window.__top();
  if (!n) return {layer: null};
  const r = n.getBoundingClientRect(), i = 14;
  const pts = [[(r.left + r.right) / 2, (r.top + r.bottom) / 2], [r.left + i, r.top + i], [r.right - i, r.top + i], [r.left + i, r.bottom - i], [r.right - i, r.bottom - i]];
  const hits = pts.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && n.contains(e); });
  const a = document.activeElement;
  return {layer: window.__name(n), box: [r.left, r.top, r.right, r.bottom].map(Math.round), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
    over: hits.every(Boolean), focus: n.contains(a) || n === a || !!n.closest('dialog') && n.closest('dialog') === a, active: a ? (a.id || a.className || a.tagName).toString().slice(0, 60) : null};
};
window.__tip = () => {
  const t = [...document.querySelectorAll('.k7-tip.is-in')].pop();
  if (!t) return {layer: null};
  const r = t.getBoundingClientRect(), d = [...document.querySelectorAll('dialog[open]')].pop();
  return {layer: 'tooltip ' + t.textContent.trim().slice(0, 40), box: [r.left, r.top, r.right, r.bottom].map(Math.round), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, over: !d || d.contains(t), focus: true};
};
window.__mark = (root, sel) => {
  document.querySelectorAll('[data-walk]').forEach((n) => n.removeAttribute('data-walk'));
  const seen = new Set(), out = [];
  for (const n of document.querySelectorAll(root + ' ' + sel)) {
    if (n.disabled || n.getAttribute('aria-disabled') === 'true' || n.closest('[inert], [hidden]') || !n.getClientRects().length) continue;
    const kind = n.getAttribute('data-kit') + (n.getAttribute('data-variant') || '') + (n.getAttribute('data-tip') || n.getAttribute('aria-label') || n.textContent || '').trim().replace(/ (for|than) .*/, '').slice(0, 30);
    if (seen.has(kind)) continue;
    seen.add(kind); n.setAttribute('data-walk', String(out.length)); out.push((n.getAttribute('aria-label') || n.getAttribute('data-tip') || n.textContent || '').trim().slice(0, 50));
  }
  return out;
};
window.__at = (sel) => { const n = document.querySelector(sel); if (!n) return null; n.scrollIntoView({block: 'center'}); const r = n.getBoundingClientRect(); return [Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2)]; };
window.__notice = () => {
  const n = document.querySelector('.k7-notify[data-in]');
  if (!n) return {layer: null};
  const b = n.querySelector('.k7-btn').getBoundingClientRect(), r = n.getBoundingClientRect(), e = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
  return {layer: 'notice', box: [r.left, r.top, r.right, r.bottom].map(Math.round), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, over: !!e && n.contains(e), focus: true};
};
window.__say = () => __hx.kit.notify('A notice over Settings', {ms: 4000, action: {label: 'Undo', onClick() { window.__undone = true; }}});
window.__under = (x, y) => { const e = document.elementFromPoint(x, y); return {under: e ? (e.tagName + '.' + e.className).slice(0, 80) : null, leaving: document.querySelectorAll('[data-leaving]').length, errors: window.__errors || []}; };
window.addEventListener('error', (e) => { (window.__errors ||= []).push(String(e.message).slice(0, 160)); });
