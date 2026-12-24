import type { Force, State, StageCtx, Tag } from './types';

type Part = Node | string;
const toNode = (p: Part): Node => {
  if (typeof p !== 'string') return p;
  const t = document.createElement('template'); t.innerHTML = p.trim();
  return t.content.childNodes.length === 1 ? (t.content.firstChild as Node) : t.content;
};
export const put = (root: HTMLElement, ...parts: Part[]): void => { for (const p of parts) root.append(toNode(p)); };
export function line(root: HTMLElement, ...parts: Part[]): HTMLElement {
  const r = document.createElement('div'); r.className = 'lab-row';
  for (const p of parts) r.append(toNode(p));
  root.append(r);
  return r;
}
export function fill(root: HTMLElement, ...parts: Part[]): HTMLElement {
  const r = document.createElement('div'); r.className = 'lab-fill';
  for (const p of parts) r.append(toNode(p));
  root.append(r);
  return r;
}
export function list(root: HTMLElement, html: string, width = 280): HTMLElement {
  const ul = document.createElement('ul'); ul.className = 'ui-rows'; ul.style.width = width + 'px';
  ul.innerHTML = html;
  root.append(ul);
  return ul;
}

export const stage = (tags: readonly Tag[], render: (ctx: StageCtx) => void | Promise<void>, extra: Omit<State, 'tags' | 'render'> = {}): State => ({ tags, render, ...extra });

export function forced(base: State, sel: string, tagSuffix = true): Record<string, State> {
  const out: Record<string, State> = {};
  for (const [name, f] of [['hover', 'hover'], ['focus', 'focus'], ['pressed', 'active']] as const) {
    const force: Force[] = [...(base.force ?? []), { sel, state: f }];
    out[name] = { ...base, force, tags: tagSuffix ? [...base.tags, f === 'active' ? 'active' : f] : base.tags };
  }
  return out;
}
export const frames = (n = 2): Promise<void> => new Promise((r) => { const f = (): void => { if (--n <= 0) r(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
export async function settled<T>(root: HTMLElement, p: Promise<T>): Promise<T> {
  let done = false;
  void p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 30 && !done; i++) {
    await frames(1);
    for (const a of root.getAnimations({ subtree: true })) if (a.playState !== 'finished') { try { a.finish(); } catch { } }
    await Promise.resolve();
  }
  return p;
}
