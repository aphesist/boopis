window.__follow = (() => {
  const VIEWS = {
    chat: { sc: '#hx-view-bots .bt-room:not(.bt-group) .bt-scroll', log: '.bt-log', zone: '#hx-view-bots .bt-room:not(.bt-group) .bt-composer-zone' },
    room: { sc: '#hx-view-bots .bt-group .bt-scroll', log: '.bt-log', zone: '#hx-view-bots .bt-group .bt-composer-zone' },
    session: { sc: '#hx-view-session .ss-scroll', log: '.ss-col', zone: '#hx-view-session .ss-composer' }
  };
  const one = (k) => { const v = VIEWS[k], sc = document.querySelector(v.sc); return { sc, log: sc.querySelector(v.log), zone: document.querySelector(v.zone) }; };
  const last = (log) => { const kids = [...log.children].filter((c) => c.getBoundingClientRect().height > 0); return kids[kids.length - 1]; };
  const look = (k) => {
    const { sc, log, zone } = one(k), end = last(log), r = end.getBoundingClientRect(), z = zone.getBoundingClientRect(), jump = zone.querySelector('[data-jump]');
    return { overflow: sc.scrollHeight > sc.clientHeight + 40, top: Math.round(sc.scrollTop), left: Math.round(sc.scrollHeight - sc.scrollTop - sc.clientHeight), under: Math.round(r.bottom - z.top), seen: r.bottom > sc.getBoundingClientRect().top, jump: jump && !jump.hidden && jump.getBoundingClientRect().height > 0 ? jump.textContent : null, turns: log.querySelectorAll('[data-hx-turn]').length };
  };
  let watching = null, ups = 0;
  return {
    look,
    jolt(k, by) {
      const { sc } = one(k), was = sc.style.bottom, frames = [by, 0, by, 0, -by, 0];
      return new Promise((done) => { const step = () => { const d = frames.shift(); if (d === undefined) { sc.style.bottom = was; requestAnimationFrame(() => { done(); }); return; } sc.style.bottom = -d + 'px'; requestAnimationFrame(step); }; requestAnimationFrame(step); });
    },
    reads(k) { const { sc } = one(k); ups = 0; new MutationObserver(() => { if (sc.hasAttribute('data-read-up')) ups++; }).observe(sc, { attributes: true, attributeFilter: ['data-read-up'] }); },
    read() { const n = ups; ups = 0; return n; },
    line() {
      const { sc } = one('room'), n = sc.querySelector('[data-unread]'), b = sc.getBoundingClientRect();
      return { ...look('room'), at: n ? Math.round(n.getBoundingClientRect().top - b.top) : null, below: n ? [...sc.querySelectorAll('[data-hx-turn]')].filter((t) => n.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING).length : 0 };
    },
    long(k) {
      const { log } = one(k), t = log.querySelector('[data-hx-turn]');
      for (let i = 0; i < 12; i++) { const p = t.cloneNode(true); for (const a of ['data-hx-turn', 'data-turn-id', 'tabindex']) p.removeAttribute(a); for (const c of p.querySelectorAll('[data-kit~="AskCard"]')) c.remove(); p.style.marginBottom = 'var(--sp-4)'; log.insertBefore(p, t); }
    },
    send(k, text) { const c = one(k).zone.querySelector('.k7-composer__text'); c.dispatchEvent(new CustomEvent('ui:send', { bubbles: true, detail: { text } })); },
    up(k, by) { const { sc } = one(k); sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -by, bubbles: true })); sc.scrollTop -= by; },
    jump(k) { one(k).zone.querySelector('[data-jump]').click(); },
    watch(k) {
      const w = watching = { frames: 0, late: 0, worst: 0, on: true }; let run = 0;
      const seen = () => { if (!w.on) return; const x = look(k); w.frames++; run = x.under > 0 ? run + 1 : 0; w.late = Math.max(w.late, run); w.worst = Math.max(w.worst, x.under); requestAnimationFrame(step); };
      const step = () => { setTimeout(seen, 0); };
      requestAnimationFrame(step);
    },
    stop() { const w = watching; w.on = false; return { frames: w.frames, late: w.late, worst: w.worst }; }
  };
})();
