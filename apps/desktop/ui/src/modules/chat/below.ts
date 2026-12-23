import { kit } from '@boopis/ui';
import { read, write } from '../../core/frame';
import { fromEnd, seen } from './follow-end';
import type { FollowEnd } from './follow-end';
import { revealClear } from './follow-zone';

const WAITS = '[data-kit~="AskCard"][data-state="needs"], hx-card[data-kind="form"], .hx-ob:not([data-past]) > [data-ob]:not([data-ob="connector"])', PLACED = 700;
export const WAITING = 'Waiting for you', NEWS = 'New messages';

export interface Below {
  el: HTMLButtonElement;
  news(label: string | null): void;
  sync(): void;
}
export interface BelowOpts {
  scroll: HTMLElement;
  end: () => FollowEnd;
  held?: () => boolean;
  away?: () => boolean;
  reached?: () => void;
  then: () => void;
}

const open = (c: Element): boolean => !c.matches('hx-card') || !/^(done|cancelled|expired|deferred)$/.test((c as Element & { state?: string }).state ?? '');

function waitingOut(sc: HTMLElement): { card: HTMLElement; up: boolean } | null {
  const cards = [...sc.querySelectorAll<HTMLElement>(WAITS)].filter(open);
  if (!cards.length) return null;
  const box = sc.getBoundingClientRect(), line = box.bottom - (parseFloat(getComputedStyle(sc).paddingBottom) || 0);
  for (const card of cards.reverse()) {
    const r = card.getBoundingClientRect();
    if (r.height > 0 && (r.bottom > line + 4 || r.bottom < box.top + 48)) return { card, up: r.bottom <= line };
  }
  return null;
}

export function belowPointer(o: BelowOpts): Below {
  const draw = (icon: string): HTMLButtonElement => kit.button({ label: NEWS, variant: 'secondary', size: 28, icon, attrs: { 'data-jump': '' } }) as HTMLButtonElement;
  const b = draw('chevron-down'), marks = [b, draw('chevron-up')].map((x) => x.querySelector('svg'));
  b.classList.add('ch-below'); b.hidden = true;
  let label: string | null = null, out: ReturnType<typeof waitingOut> = null, drawn = '';
  const show = (): void => {
    const text = out ? WAITING : label ?? '', up = !!out?.up, sig = text + up;
    if (sig === drawn) return;
    drawn = sig;
    const had = b === document.activeElement, words = b.querySelector('.k7-btn__label'), mark = b.querySelector('svg'), next = marks[up ? 1 : 0];
    b.hidden = !text;
    if (words) words.textContent = text || NEWS;
    if (next && mark !== next) mark?.replaceWith(next);
    if (!text && had) o.then();
  };
  let asked = false, since = 0, again: ReturnType<typeof setTimeout> | null = null;
  const placed = (): boolean => {
    const now = performance.now();
    if (!since) since = now;
    if (now - since >= PLACED) return true;
    again ??= setTimeout(() => { again = null; sync(); }, PLACED);
    return false;
  };
  const sync = (): void => {
    if (asked) return;
    asked = true;
    read(() => {
      asked = false;
      if (o.away?.() || (o.scroll.clientHeight && !seen(o.scroll))) return;
      const end = o.end().following() || fromEnd(o.scroll) <= 2, found = o.scroll.clientHeight ? waitingOut(o.scroll) : null;
      if (!found) since = 0;
      const next = found && (!o.held?.() || out || placed()) ? found : null;
      write(() => { out = next; if (end) { if (label !== null) label = null; o.reached?.(); } show(); });
    });
  };
  b.addEventListener('click', () => {
    if (out) { revealClear(o.scroll, out.card); out = null; } else { label = null; o.end().toEnd(); o.reached?.(); }
    show(); sync(); o.then();
  });
  return { el: b, news: (l) => { if (l === label || (l !== null && o.end().following())) return; label = l; show(); sync(); }, sync };
}
