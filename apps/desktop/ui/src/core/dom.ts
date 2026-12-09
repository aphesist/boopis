/* DOM and string helpers shared by every module (one implementation per concern, STANDARDS section 1).
   `$` throws when an element the markup promises is missing: that is a programmer error, never user input. */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c] ?? c);

export type AttrValue = string | number | boolean | null | undefined;
export type Attrs = Record<string, AttrValue>;
/** attributes as a string: null, undefined and false are dropped, true is a bare attribute */
export const attrs = (o?: Attrs | null): string =>
  Object.entries(o ?? {})
    .filter(([, v]) => v != null && v !== false)
    .map(([k, v]) => (v === true ? ' ' + k : ' ' + k + '="' + esc(v) + '"'))
    .join('');
export const cx = (...a: unknown[]): string => a.filter(Boolean).join(' ');
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export const isMac: boolean = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

/* reduced motion: one query for the app. Reduce, never freeze (owner decision). */
const RMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reduced = (): boolean => !!RMQ && RMQ.matches;
export const onReducedChange = (fn: (reduced: boolean) => void): void => {
  if (RMQ && RMQ.addEventListener) RMQ.addEventListener('change', (e) => fn(e.matches));
};

let uid = 0;
export const nid = (prefix = 'ui'): string => prefix + (++uid).toString(36);

let made: ((n: HTMLElement) => void) | null = null;
/** a hook on every element el() (given a class) and frag() make, before the page has it: the shell writes its layout targets there (layout.ts) */
export function onMade(fn: (n: HTMLElement) => void): void { made = fn; }

/** The first element of an HTML string, parsed through a template (nothing runs). */
export function frag<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const first = t.content.firstElementChild;
  if (!first) throw new Error('frag: no element in ' + html.slice(0, 40));
  if (made && first instanceof HTMLElement) made(first);
  return first as T;
}

/** Dispatch a bubbling CustomEvent; false when a listener called preventDefault on a cancelable one. */
export function fire<D>(el: EventTarget, type: string, detail?: D, cancelable = false): boolean {
  return el.dispatchEvent(new CustomEvent<D>(type, { detail: detail as D, bubbles: true, cancelable }));
}

export function $<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T {
  const n = root.querySelector<T>(sel);
  if (!n) throw new Error('missing element: ' + sel);
  return n;
}
export const q = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null => root.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => Array.from(root.querySelectorAll<T>(sel));

/** A token's value in ms (a duration custom property), with a fallback. */
export function tokenMs(name: string, fallback: number): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return isNaN(n) ? fallback : /ms$/.test(v) ? n : n * 1000;
}

export type Kids = Node | string | null | undefined | false | readonly Kids[];
/** createElement with attributes and children. Keys: class, html, text, on<event>; anything else is an attribute. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, a?: Record<string, unknown> | null, kids?: Kids): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (a) {
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v == null || v === false) continue;
      if (k === 'class') n.className = String(v);
      else if (k === 'html') n.innerHTML = String(v);
      else if (k === 'text') n.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v as EventListener);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
  }
  const add = (c: Kids): void => {
    if (c == null || c === false || c === '') return;
    if (Array.isArray(c)) c.forEach(add);
    else n.append(c as Node | string);
  };
  add(kids);
  if (made && a && a['class']) made(n);
  return n;
}

export const focusable = (n: Element | null): n is HTMLElement => !!n && typeof (n as HTMLElement).focus === 'function';
export const isField = (n: EventTarget | null): boolean =>
  n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
export const hhmm = (d = new Date()): string => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
export const cap1 = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** F8's parts of a view, as drawn: holds outside form cards, then open blanks (with `blanks`), then each card's target, each once, no ghost
    or disabled control; an aria-disabled hold stays, focusable so its reason can be read (a team plan with problems) */
export function waitingParts(view: HTMLElement, blanks: boolean): HTMLElement[] {
  const live = (el: HTMLElement): boolean => !el.closest('.cd-ghost') && !(el as HTMLButtonElement).disabled;
  const all = (s: string): HTMLElement[] => [...view.querySelectorAll<HTMLElement>(s)].filter(live);
  const holds = all('[data-hold]').filter((el) => !el.closest('hx-card') && (!el.closest('[data-kit~="AskCard"]') || !!el.closest('[data-kit~="AskCard"][data-state="needs"]')));
  const open = blanks ? all('[data-kit~="AskCard"][data-blank][data-state="needs"] button').filter((b, i, a) => a.findIndex((x) => x.closest('[data-blank]') === b.closest('[data-blank]')) === i) : [];
  return [...holds, ...open, ...all('hx-card [data-hx-attention]')];   /* disjoint: holds outside cards, blanks hold nothing, targets inside */
}
/* the last resort for a part with no id: the element itself, known only while it stays drawn (a dev build refuses it, `keyedParts`) */
const own = new WeakMap<Element, string>();
let owned = 0;
/** a waiting part's key, the same across redraws: its form card's form id; else `data-wait-key` (a bot's ask), `data-form-id` (a tool row, an
    approval) or `data-key` (a held plan, a parked step); else its blank's turn; else the element itself */
export function waitKey(el: HTMLElement): string {
  const card = el.closest('hx-card') as (HTMLElement & { data?: { id?: unknown } }) | null;
  if (card?.data?.id != null) return 'card:' + String(card.data.id);
  const tagged = el.closest<HTMLElement>('[data-wait-key],[data-form-id],[data-key]');
  if (tagged) return 'id:' + (tagged.dataset['waitKey'] ?? tagged.dataset['formId'] ?? tagged.dataset['key'] ?? '');
  const turn = el.closest('[data-blank]') ? el.closest<HTMLElement>('[data-turn-id]')?.dataset['turnId'] : undefined;
  if (turn) return 'blank:' + turn;
  if (!own.has(el)) own.set(el, 'el:' + String(++owned));
  return own.get(el) as string;
}
/** a tab's parts as F8 gets them; a dev build fails loudly on one with no key of its own or a key twice (F8 could then not keep its place) */
export function keyedParts(parts: HTMLElement[]): HTMLElement[] {
  if (import.meta.env.DEV) {
    const keys = parts.map(waitKey), bad = keys.find((k, i) => k === 'id:' || k.startsWith('el:') || keys.indexOf(k) !== i);
    if (bad != null) throw new Error('F8: a waiting part has ' + (bad === 'id:' || bad.startsWith('el:') ? 'no key of its own' : 'the key ' + bad + ' twice'));
  }
  return parts;
}
