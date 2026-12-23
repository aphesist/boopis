const ORB_LOOK = new Set(['shape', 'color', 'eye-color', 'size', 'label', 'surface', 'face-scale', 'home', 'shadow', 'still', 'static']);

const keyOf = (n: Node): string | null => {
  if (n.nodeType !== 1) return null;
  const e = n as Element;
  return e.id || e.getAttribute('data-key') || e.getAttribute('data-bot') || e.getAttribute('data-gid') || e.getAttribute('data-value') || null;
};
const same = (a: Node, b: Node): boolean => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

const RUNTIME = /^(data-sq-|data-sel-|data-more-|data-scrolling$|data-glance$|data-lab-|data-ring-off$|data-sliding$|data-moving$|aria-describedby$|role$)/;
const MOTION = /^(data-presence|data-drawer|data-leaving|data-built|data-dip)$/;
const owned = (cur: Element, name: string): boolean => MOTION.test(name) ||
  ((name === 'hidden' || name === 'open') && cur.hasAttribute('data-presence')) || (name === 'inert' && cur.hasAttribute('data-drawer')) ||
  ((name === 'data-at' || name === 'data-measured') && cur.classList.contains('k7-selmark'));
let orbAll = false;
function syncAttrs(cur: Element, next: Element): void {
  const orb = cur.tagName === 'ORB-AVATAR' && !orbAll;
  for (const a of [...cur.attributes]) {
    if (next.hasAttribute(a.name) || a.name === 'style' || RUNTIME.test(a.name) || owned(cur, a.name) || (orb && !ORB_LOOK.has(a.name))) continue;
    cur.removeAttribute(a.name);
  }
  for (const a of [...next.attributes]) {
    if (orb && !ORB_LOOK.has(a.name) && cur.hasAttribute(a.name)) continue;
    if (a.name === 'style') { mergeStyle(cur as HTMLElement, next as HTMLElement); continue; }
    if (owned(cur, a.name)) continue;
    if (cur.getAttribute(a.name) !== a.value) cur.setAttribute(a.name, a.value);
  }
}
function mergeStyle(cur: HTMLElement, next: HTMLElement): void {
  for (let i = 0; i < next.style.length; i++) {
    const k = next.style.item(i), v = next.style.getPropertyValue(k);
    if (cur.style.getPropertyValue(k) !== v) cur.style.setProperty(k, v);
  }
}
function morphNode(cur: Node, next: Node): void {
  if (cur.nodeType === 3 || cur.nodeType === 8) { if (cur.nodeValue !== next.nodeValue) cur.nodeValue = next.nodeValue; return; }
  const c = cur as Element, n = next as Element;
  syncAttrs(c, n);
  if (c.tagName === 'ORB-AVATAR') return;
  morphChildren(c, n);
}
const orbs = (host: ParentNode): Element[] => [...host.children].filter((n) => n.matches('.ui-orb'));
function morphOrb(c: Element, w: Element): void {
  const was = orbAll;
  orbAll = true;
  try { morphNode(c, w); } finally { orbAll = was; }
}
function morphChildren(cur: ParentNode, next: ParentNode): void {
  if (!next.childNodes.length && (cur as Element).parentElement?.hasAttribute('data-built') && (cur as Element).classList?.contains('k7-drawer__body')) return;
  const want = [...next.childNodes], [mine, ...others] = orbs(cur), [theirs, ...more] = orbs(next);
  const lone = !!mine && !!theirs && !others.length && !more.length && !same(mine, theirs);
  let i = 0;
  for (const w of want) {
    let c = cur.childNodes[i] ?? null;
    while (c && !same(c, w) && !(lone && c === mine) && keyOf(c) !== null && !want.some((x) => same(c as Node, x))) { const dead = c; c = c.nextSibling; dead.remove(); }
    if (lone && w === theirs && c === mine) morphOrb(mine, theirs);
    else if (c && same(c, w)) morphNode(c, w);
    else cur.insertBefore(w, c);
    i++;
  }
  while (cur.childNodes.length > i) (cur.lastChild as ChildNode).remove();
}

export function morph(host: Element, html: string, o: { orbState?: boolean } = {}): void {
  const t = document.createElement('template');
  t.innerHTML = html;
  orbAll = !!o.orbState;
  try { morphChildren(host, t.content); } finally { orbAll = false; }
}
export function morphTo(host: Element, next: ParentNode): void { morphChildren(host, next); }
export function patch(cur: Element, next: string | Element): boolean {
  let n: Element | null = typeof next === 'string' ? null : next;
  if (typeof next === 'string') { const t = document.createElement('template'); t.innerHTML = next.trim(); n = t.content.firstElementChild; }
  if (!n || n.tagName !== cur.tagName) return false;
  morphNode(cur, n);
  return true;
}
export const morphEl = (cur: Element, html: string): boolean => patch(cur, html);
