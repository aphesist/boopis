import { reduced, tokenMs } from '../../core/dom';
import { selectTab } from '../shell/chrome';
import { mountSide } from '../shell/stages';

let at = 0, held: Array<() => void> | null = null;
const easeOut = (): string => getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim() || 'ease-out';
const painted = (fn: () => void): void => { requestAnimationFrame(() => { requestAnimationFrame(fn); }); };
export const sinceSwitch = (): number => (at ? Date.now() - at : Infinity);
export function withFade(fn: () => void): void { if (!held) { fn(); return; } held.push(fn); release?.(); }
let release: (() => void) | null = null;
export function switchToBots(go: () => void, over: () => void = () => undefined): void {
  const app = document.getElementById('hx-app'), seg = document.getElementById('hx-seg'), name = app?.querySelector<HTMLElement>('.k7-chrome .k7-title__name');
  const red = reduced(), beat = red ? 0 : tokenMs('--dur-2', 200);
  if (seg?.querySelector('.k7-seg__item[data-value="bots"]')) selectTab(seg, 'bots');
  const out = red ? null : name?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: beat, easing: easeOut(), fill: 'forwards' });
  window.setTimeout(() => {
    held = []; app?.setAttribute('data-handoff', 'hold');
    let fading = false;
    const fade = (): void => {
      app?.setAttribute('data-handoff', red ? 'dip' : ''); at = Date.now();
      if (red && app) dipAcross(app);
      out?.cancel(); name?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-land', 680), easing: 'linear' });
      const go2 = held ?? []; held = null; for (const f of go2) f();
      window.setTimeout(() => { if (app?.getAttribute('data-handoff') !== 'hold') app?.removeAttribute('data-handoff'); at = 0; over(); }, tokenMs('--dur-land', 680) + tokenMs('--dur-2', 200));
    };
    release = () => { if (fading) return; fading = true; release = null; painted(fade); };
    window.setTimeout(() => { release?.(); }, tokenMs('--dur-hold', 1000));
    go();
  }, beat);
}
function dipAcross(app: HTMLElement): void {
  const t = tokenMs('--dur-land', 680), h = t / 2, o = { duration: t, easing: 'linear' }, half = { duration: h, easing: 'linear' };
  for (const el of app.querySelectorAll<HTMLElement>('.hx-view[data-view="session"]')) el.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...o, fill: 'forwards' });
  for (const el of app.querySelectorAll<HTMLElement>('.hx-view[data-view="bots"], .hx-foot .k7-sfoot__me')) el.animate?.([{ opacity: 0 }, { opacity: 1 }], o);
  for (const el of app.querySelectorAll<HTMLElement>('.hx-list[data-list="session"]')) el.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...half, fill: 'forwards' });
  for (const el of app.querySelectorAll<HTMLElement>('.hx-list[data-list="bots"]')) el.animate?.([{ opacity: 0 }, { opacity: 1 }], { ...half, delay: h, fill: 'backwards' });
}
// HAZARD: WebKitGTK holds a frame for a view's first mount, so it is done before the cross-fade.
export function readyBots(): void { mountSide('bots'); }
