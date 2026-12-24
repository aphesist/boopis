const SLACK = 1;

export interface Edges { top: boolean; bottom: boolean; left: boolean; right: boolean }

export function edgesOf(el: Element): Edges {
  const x = el.classList.contains('ui-scroll--x'), both = el.classList.contains('ui-scroll--both'), y = !x || both;
  const sx = x || both;
  const top = y && el.scrollTop > SLACK, bottom = y && el.scrollTop + el.clientHeight < el.scrollHeight - SLACK;
  const left = sx && el.scrollLeft > SLACK, right = sx && el.scrollLeft + el.clientWidth < el.scrollWidth - SLACK;
  return { top, bottom, left, right };
}

const FLAGS = [['top', 'data-more-top'], ['bottom', 'data-more-bottom'], ['left', 'data-more-left'], ['right', 'data-more-right']] as const;

function write(el: Element, e: Edges): void {
  for (const [k, attr] of FLAGS) if (el.hasAttribute(attr) !== e[k]) el.toggleAttribute(attr, e[k]);
  const frame = el.parentElement;
  if (frame?.classList.contains('k7-sframe')) for (const [k, attr] of FLAGS.slice(0, 2)) if (frame.hasAttribute(attr) !== e[k]) frame.toggleAttribute(attr, e[k]);
}

export function update(el: Element): void { write(el, edgesOf(el)); }

const IDLE_MS = 800;
const moving = new Map<Element, number>();
let idleTimer = 0;
function idleMs(): number {
  const v = parseFloat(getComputedStyle(document.body).getPropertyValue('--scroll-idle'));
  return Number.isFinite(v) && v > 0 ? v : IDLE_MS;
}
let idle = 0;
function sweep(): void {
  idleTimer = 0;
  const now = performance.now();
  let next = Infinity;
  for (const [el, t] of moving) {
    if (now - t >= idle - 1 || !el.isConnected) { moving.delete(el); el.removeAttribute('data-scrolling'); }
    else next = Math.min(next, idle - (now - t));
  }
  if (moving.size) idleTimer = window.setTimeout(sweep, next);
}
export function scrolling(el: Element): void {
  if (!idle) idle = idleMs();
  if (!moving.has(el)) el.setAttribute('data-scrolling', '');
  moving.set(el, performance.now());
  if (!idleTimer) idleTimer = window.setTimeout(sweep, idle);
}

let started = false;
const pending = new Set<Element>();
let frame = 0;
let ro: ResizeObserver | null = null;
let mo: MutationObserver | null = null;
const watched = new WeakSet<Element>();

function flush(): void {
  frame = 0;
  const list = [...pending].filter((el) => el.isConnected);
  pending.clear();
  const read = list.map((el) => edgesOf(el));
  list.forEach((el, i) => { write(el, read[i] as Edges); });
}
function soon(el: Element): void {
  pending.add(el);
  if (!frame) frame = requestAnimationFrame(flush);
}
const scrollerOf = (el: Element): Element | null => (el.classList.contains('ui-scroll') ? el : el.parentElement?.classList.contains('ui-scroll') ? el.parentElement : null);

function watch(sc: Element): void {
  if (!watched.has(sc)) { watched.add(sc); ro?.observe(sc); }
  for (const c of sc.children) if (!watched.has(c)) { watched.add(c); ro?.observe(c); }
  soon(sc);
}
function scan(root: Element): void {
  if (root.classList.contains('ui-scroll')) watch(root);
  for (const sc of root.querySelectorAll('.ui-scroll')) watch(sc);
}

export function start(): void {
  if (started || typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
  started = true;
  ro = new ResizeObserver((entries) => { for (const en of entries) { const sc = scrollerOf(en.target); if (sc) soon(sc); } });
  mo = new MutationObserver((muts) => {
    for (const m of muts) {
      const t = m.target as Element;
      if (t.classList?.contains('ui-scroll')) watch(t);
      for (const nd of m.addedNodes) if (nd.nodeType === 1) scan(nd as Element);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('scroll', (e) => { const t = e.target; if (!(t instanceof Element)) return; if (t.classList.contains('ui-scroll')) soon(t); scrolling(t); }, { capture: true, passive: true });
  scan(document.documentElement);
}

export const scrollEdges = { start, update, edgesOf, scrolling };
