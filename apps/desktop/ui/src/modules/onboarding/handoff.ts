/* O-H01 into the boopis bot's chat, the switch itself (owner: "logo/bot transitions to the boopis bot and the bots tab appears and swaps
   automatically"): the Sessions/Bots switch moves to Bots, then the two views cross-fade while the bot glides to its chat's head. */
import { reduced, tokenMs } from '../../core/dom';
import { selectTab } from '../shell/chrome';
import { mountSide } from '../shell/stages';

let at = 0, held: Array<() => void> | null = null;
const easeOut = (): string => getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim() || 'ease-out';
/** the frame after next: what the tab change drew has been painted once */
const painted = (fn: () => void): void => { requestAnimationFrame(() => { requestAnimationFrame(fn); }); };
/** how long ago the views began to cross-fade (ms); Infinity when no hand-off is in flight (motion.ts landed times its glide by it) */
export const sinceSwitch = (): number => (at ? Date.now() - at : Infinity);
/** `fn` as the cross-fade starts: at once when no hand-off is holding its views (motion.ts landed starts the bot's glide with it) */
export function withFade(fn: () => void): void { if (!held) { fn(); return; } held.push(fn); release?.(); }
/* the hold ends once the chat has been drawn (its glide asks for the fade: withFade), or after a hold at most */
let release: (() => void) | null = null;
/** the switch moves to Bots (the kit's own motion); a beat later `go` changes the tab, both views held as they stood (`data-handoff="hold"`)
    until the chat is drawn and painted, so no frame WebKitGTK spends on that is part of the cross-fade that follows (onboarding.css) */
export function switchToBots(go: () => void, over: () => void = () => undefined): void {
  const app = document.getElementById('hx-app'), seg = document.getElementById('hx-seg'), name = app?.querySelector<HTMLElement>('.k7-chrome .k7-title__name');
  const red = reduced(), beat = red ? 0 : tokenMs('--dur-2', 200);
  if (seg?.querySelector('.k7-seg__item[data-value="bots"]')) selectTab(seg, 'bots');
  /* the title's name, which the tab change writes over, goes out with the selection and comes back in with the Bots view */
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
/** reduced motion's plain cross-fade (the shell holds every transition to 1 ms there): the same fade, as animations of opacity alone; the
    lists' words, which share a place, leave in its first half and come in its second (the composer's swap in one frame, by its CSS) */
function dipAcross(app: HTMLElement): void {
  const t = tokenMs('--dur-land', 680), h = t / 2, o = { duration: t, easing: 'linear' }, half = { duration: h, easing: 'linear' };
  for (const el of app.querySelectorAll<HTMLElement>('.hx-view[data-view="session"]')) el.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...o, fill: 'forwards' });
  for (const el of app.querySelectorAll<HTMLElement>('.hx-view[data-view="bots"], .hx-foot .k7-sfoot__me')) el.animate?.([{ opacity: 0 }, { opacity: 1 }], o);
  for (const el of app.querySelectorAll<HTMLElement>('.hx-list[data-list="session"]')) el.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...half, fill: 'forwards' });
  for (const el of app.querySelectorAll<HTMLElement>('.hx-list[data-list="bots"]')) el.animate?.([{ opacity: 0 }, { opacity: 1 }], { ...half, delay: h, fill: 'backwards' });
}
/** the Bots side drawn ahead, while the hand-off's line stands: its first mount is not done inside the cross-fade, where WebKitGTK would
    hold a frame for it */
export function readyBots(): void { mountSide('bots'); }
