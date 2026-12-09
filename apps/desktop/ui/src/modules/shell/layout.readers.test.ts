/* The layout targets do not inherit (L-code-56): a reader has them only if layout.ts wrote them on it. These check the ways it does:
   el() and frag() as they make a reader, the notice host's observer, and that no other markup makes a reader unseen. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { el, frag } from '../../core/dom';
import { kit } from '@boopis/ui';
import { sh } from './ctx';
import type { Els } from './ctx';
import { computeNow, READERS, watchReaders } from './layout';

beforeAll(() => {
  document.body.innerHTML = '<div id="hx-app"><div class="hx-scrim" id="hx-scrim" hidden></div><div class="hx-notify" id="hx-notify" data-notify-host></div></div>';
  sh.app = document.getElementById('hx-app') as HTMLElement;
  sh.el = { scrim: document.getElementById('hx-scrim') } as unknown as Els;
  watchReaders();
  computeNow();
});

describe('a reader has its targets before the page has it', () => {
  it('el() writes them on a reader it makes', () => {
    const n = el('div', { class: 'bt-col' });
    expect(n.style.getPropertyValue('--hx-col-w-to')).toMatch(/px$/);
    expect(n.style.getPropertyValue('--hx-col-left-to')).toMatch(/px$/);
    expect(el('div', { class: 'bt-log' }).getAttribute('style')).toBeNull();
  });
  it('frag() writes them on the readers inside the tree it makes (a session frame: its scroller and its edges)', () => {
    const f = frag(kit.html.scrollFrame({ class: 'ss-frame', attrs: { class: 'ss-scroll' } }));
    expect((f.querySelector('.ss-scroll') as HTMLElement).style.getPropertyValue('--hx-dock-space-to')).toMatch(/px$/);
    expect((f.querySelector(':scope > .k7-sframe__edges') as HTMLElement).style.getPropertyValue('--hx-dock-space-to')).toMatch(/px$/);
    expect(f.style.getPropertyValue('--hx-dock-space-to')).toBe('');
  });
  it('the Notice layer put in the notice host has them after a microtask', async () => {
    const n = document.createElement('div'); n.className = 'k7-notify';
    (document.querySelector('[data-notify-host]') as HTMLElement).append(n);
    await Promise.resolve();
    expect(n.style.getPropertyValue('--hx-center-x-to')).toMatch(/px$/);
    expect(n.style.getPropertyValue('--hx-dock-space-to')).toMatch(/px$/);
  });
});

/* markup is not made by el()/frag() one element at a time: a reader written in a string reaches the page unstamped unless frag() parses it */
const MARKUP_OK = new Set([
  'modules/shell/index.ts',                          // the failed-module stub: publishTargets() after it
  'components/v7/window-chrome/window-chrome.ts',    // the kit's chrome, through frag() and stamped at mount
  'components/v7/scroll-frame/scroll-frame.ts'       // the kit's scroll frame, through frag()
]);
describe('no reader is written in string markup outside the allowlist', () => {
  it('finds none', () => {
    const SRC = join(__dirname, '..', '..');
    const ts = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'lab' ? [] : ts(join(d, e.name))) : /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [join(d, e.name)] : []);
    const classes = [...new Set(Object.values(READERS).flatMap((v) => v.split(',').map((x) => /\.([\w-]+)$/.exec(x.trim())?.[1] ?? '')))];
    const re = new RegExp('class=\\\\?["\'](?:[^"\']*\\s)?(' + classes.join('|') + ')(?=[\\s"\'\\\\])');
    const hits: string[] = [];
    for (const f of ts(SRC)) {
      const rel = f.slice(SRC.length + 1);
      if (MARKUP_OK.has(rel)) continue;
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => { const m = re.exec(l); if (m) hits.push(rel + ':' + (i + 1) + ' ' + m[1]); });
    }
    expect(hits).toEqual([]);
  });
});
