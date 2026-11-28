/* What the person sees when the app cannot start: a plain, readable notice with the stable error code and a Retry. It covers the
   whole window, title bar included, so like first run it carries the window's own title bar (its controls and a drag area: the
   window is undecorated, and without them a failed start left no way to move, shrink or close it). 2c (the owner: "looks ugly"): board
   S36's compact line, the kit's SystemLine (error) that hugs its words, "boopis could not reach its engine" with Retry; under it the
   code in small muted mono, no chip; the engine's own words whole behind "Details" (the kit's Disclosure). `notice.css` places it. */
import { kit } from '@boopis/ui';
import { esc } from '../core/dom';
import { windowBar } from './window-controls';
import type { WindowControls } from './window-controls';

export interface NoticeOptions {
  /** where the layer goes; the page's body when absent */
  mount?: HTMLElement;
  /** the window's controls for the layer's title bar; the page's own controller when absent */
  windowControls?: WindowControls;
  /** what Retry does; reloading the page (the start runs again) when absent */
  retry?: () => void;
}

export function showStartupFailure(err: unknown, opts: NoticeOptions = {}): HTMLElement {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const message = err instanceof Error ? err.message : String(err);
  const root = document.createElement('div');
  root.className = 'hx-notice';
  /* a v7 root of its own (it covers the window outside the app's), in the scheme of the theme */
  const light = document.documentElement.getAttribute('data-hx-theme') === 'light' || (document.querySelector('#hx-app[data-theme]') ?? document.body).getAttribute('data-theme') === 'light';
  kit.applyTheme(root, { theme: light ? 'light' : 'dark' });
  const bar = windowBar(opts.windowControls);
  const body = document.createElement('div');
  body.className = 'hx-notice__body';
  /* one sentence and its action (the copy rules): what failed and Retry; under it the code for a report, then the engine's own words */
  body.innerHTML = kit.html.systemLine({ variant: 'error', icon: 'close', text: 'boopis could not reach its engine', action: 'Retry', attrs: { role: 'alert' } }) +
    (code ? '<code class="hx-notice__code k7-mono" data-code>' + esc(code) + '</code>' : '') +
    (message ? kit.html.disclosure({ summary: 'Details', after: '<p class="hx-notice__reason" data-reason>' + esc(message) + '</p>' }) : '');
  kit.wire(body);
  const retry = body.querySelector<HTMLButtonElement>('[data-line]') as HTMLButtonElement;
  retry.addEventListener('click', () => { (opts.retry ?? (() => { location.reload(); }))(); });
  root.append(bar.node, body);
  (opts.mount ?? document.body).append(root);
  /* the alert says it at once; Retry is the first stop (Tab), not focused: a ring at mount would stand outside the Notice's corner */
  return root;
}
