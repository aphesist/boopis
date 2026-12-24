const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c] ?? c);

export type AttrValue = string | number | boolean | null | undefined;
export type Attrs = Record<string, AttrValue>;
export const attrs = (o?: Attrs | null): string =>
  Object.entries(o ?? {})
    .filter(([, v]) => v != null && v !== false)
    .map(([k, v]) => (v === true ? ' ' + k : ' ' + k + '="' + esc(v) + '"'))
    .join('');
export const cx = (...a: unknown[]): string => a.filter(Boolean).join(' ');
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export const isMac: boolean = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

const RMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reduced = (): boolean => !!RMQ && RMQ.matches;
export const onReducedChange = (fn: (reduced: boolean) => void): void => {
  if (RMQ && RMQ.addEventListener) RMQ.addEventListener('change', (e) => fn(e.matches));
};

let uid = 0;
export const nid = (prefix = 'ui'): string => prefix + (++uid).toString(36);

let made: ((n: HTMLElement) => void) | null = null;
export function onMade(fn: (n: HTMLElement) => void): void { made = fn; }

export function frag<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  const first = t.content.firstElementChild;
  if (!first) throw new Error('frag: no element in ' + html.slice(0, 40));
  if (made && first instanceof HTMLElement) made(first);
  return first as T;
}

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

export function tokenMs(name: string, fallback: number): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return isNaN(n) ? fallback : /ms$/.test(v) ? n : n * 1000;
}

export type Kids = Node | string | null | undefined | false | readonly Kids[];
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
export function waitingParts(view: HTMLElement, blanks: boolean): HTMLElement[] {
  const live = (el: HTMLElement): boolean => !el.closest('.cd-ghost') && !(el as HTMLButtonElement).disabled;
  const all = (s: string): HTMLElement[] => [...view.querySelectorAll<HTMLElement>(s)].filter(live);
  const holds = all('[data-hold]').filter((el) => !el.closest('hx-card') && (!el.closest('[data-kit~="AskCard"]') || !!el.closest('[data-kit~="AskCard"][data-state="needs"]')));
  const open = blanks ? all('[data-kit~="AskCard"][data-blank][data-state="needs"] button').filter((b, i, a) => a.findIndex((x) => x.closest('[data-blank]') === b.closest('[data-blank]')) === i) : [];
  return [...holds, ...open, ...all('hx-card [data-hx-attention]')];
}
const own = new WeakMap<Element, string>();
let owned = 0;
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
export function keyedParts(parts: HTMLElement[]): HTMLElement[] {
  if (import.meta.env.DEV) {
    const keys = parts.map(waitKey), bad = keys.find((k, i) => k === 'id:' || k.startsWith('el:') || keys.indexOf(k) !== i);
    if (bad != null) throw new Error('F8: a waiting part has ' + (bad === 'id:' || bad.startsWith('el:') ? 'no key of its own' : 'the key ' + bad + ' twice'));
  }
  return parts;
}
