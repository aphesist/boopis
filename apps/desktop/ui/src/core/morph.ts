/* Keyed reconciliation (owner test 1, 15: "a visible orb is never redrawn"): a view that draws itself again from markup is patched in
   place instead of replaced. The new markup is parsed once; its nodes are walked beside the current ones, and a node that matches (the
   same tag and the same key: id, data-key, data-bot, data-gid, data-value) keeps its element, its listeners and, for an orb, its canvas
   and its clock: only attributes and text that differ are written. A node with no match is inserted, one left over is removed. An orb
   (`orb-avatar`) is never entered and keeps the attributes its runtime writes (its reaction, its glance, its gaze); its look attributes
   follow the markup, so a look change is written in place and orb2 morphs to it. Elements are never moved: a keyed node found later in
   the list is left where it is and the ones before it are replaced instead, except one the new markup does not have at all, which is
   removed so the nodes after it keep their elements (moving an orb's element is taking it out and putting it
   back, which WebKitGTK paints as a blank frame). */

const ORB_LOOK = new Set(['shape', 'color', 'eye-color', 'size', 'label', 'surface', 'face-scale', 'home', 'shadow', 'still', 'static']);

const keyOf = (n: Node): string | null => {
  if (n.nodeType !== 1) return null;
  const e = n as Element;
  return e.id || e.getAttribute('data-key') || e.getAttribute('data-bot') || e.getAttribute('data-gid') || e.getAttribute('data-value') || null;
};
const same = (a: Node, b: Node): boolean => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

/* attributes the kit's runtimes write on elements a view drew (the squircle's corners, the scroll area's flags, the tooltip's link, an
   orb's glance): kept when the markup does not name them */
const RUNTIME = /^(data-sq-|data-more-|data-scrolling$|data-glance$|data-lab-|aria-describedby$|role$)/;
let orbAll = false;
function syncAttrs(cur: Element, next: Element): void {
  const orb = cur.tagName === 'ORB-AVATAR' && !orbAll;
  for (const a of [...cur.attributes]) {
    if (next.hasAttribute(a.name) || a.name === 'style' || RUNTIME.test(a.name) || (orb && !ORB_LOOK.has(a.name))) continue;
    cur.removeAttribute(a.name);
  }
  for (const a of [...next.attributes]) {
    if (orb && !ORB_LOOK.has(a.name) && cur.hasAttribute(a.name)) continue;   /* its runtime's: reaction, glance, gaze */
    if (a.name === 'style') { mergeStyle(cur as HTMLElement, next as HTMLElement); continue; }
    if (cur.getAttribute(a.name) !== a.value) cur.setAttribute(a.name, a.value);
  }
}
/** the markup's declarations onto the element's own, leaving those a runtime added (the squircle's --sq-* and --r-outer) */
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
function morphChildren(cur: ParentNode, next: ParentNode): void {
  const want = [...next.childNodes];
  let i = 0;
  for (const w of want) {
    let c = cur.childNodes[i] ?? null;
    /* a keyed node the new markup no longer has (a bot that went) is removed, so the keyed nodes after it stay where they are with their
       elements and their orbs, instead of each being replaced by a copy because it sits one place off */
    while (c && !same(c, w) && keyOf(c) !== null && !want.some((x) => same(c as Node, x))) { const dead = c; c = c.nextSibling; dead.remove(); }
    if (c && same(c, w)) morphNode(c, w);
    else cur.insertBefore(w, c);
    i++;
  }
  while (cur.childNodes.length > i) (cur.lastChild as ChildNode).remove();
}

/** patch `host`'s children to `html`, keeping every element that matches; `orbState`: the markup also says each orb's reaction (a view
    that draws the bot's state into its orb, as the details pane does), so every orb attribute follows it */
export function morph(host: Element, html: string, o: { orbState?: boolean } = {}): void {
  const t = document.createElement('template');
  t.innerHTML = html;
  orbAll = !!o.orbState;
  try { morphChildren(host, t.content); } finally { orbAll = false; }
}
/** the same, from built nodes (a fragment or an element whose children are wanted) */
export function morphTo(host: Element, next: ParentNode): void { morphChildren(host, next); }
/** patch one element to the root of `html` (the same tag); false when it is another element, which the caller then replaces */
export function morphEl(cur: Element, html: string): boolean {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const next = t.content.firstElementChild;
  if (!next || next.tagName !== cur.tagName) return false;
  morphNode(cur, next);
  return true;
}
