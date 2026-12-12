// @vitest-environment jsdom
/* The hover preview of a bot (the rail's tile and the sidebar's row): the control names the bot, the preview is its last words, and a bot that has
   said nothing keeps the plain tooltip. The card itself is the tooltip's (components/tooltip.test.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { registered } from '../../core/registry';
import { setState } from '../../core/state';
import '../cards';
import './index';
import { S } from './model';
import { previewOf } from './list';

const q = <T extends HTMLElement>(sel: string, root: ParentNode = document): T => { const n = root.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  setProvider(createMockProvider({ simulate: false, fixtures: ['groups', 'paper-past'] }));
  S.bots = []; S.rows.clear(); S.groupRows.clear(); S.view = 'bot'; S.sel = null; S.groupSel = null; S.groups = []; S.groupThreads = {};
  setState({ tab: 'bots', left: 'rail' });
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div'), railHost = document.createElement('div');
  railHost.id = 'hx-rail';
  document.body.append(list, root, railHost);
  Element.prototype.scrollIntoView = (): void => undefined;
  (Element.prototype as unknown as { animate: () => void }).animate = (): void => undefined;
  Element.prototype.scrollTo = (): void => undefined;
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
});
afterEach(() => { setState({ left: 'open' }); vi.unstubAllGlobals(); vi.restoreAllMocks(); });



describe('the bots\' hover preview', () => {
  const tile = (id: string): HTMLElement => q('#hx-rail [data-bot="' + id + '"]');
  it('names the bot on its rail tile, and gives its last words with its name', () => {
    const b = S.bots[0];
    if (!b) throw new Error('no bots');
    S.threads[b.id] = [{ kind: 'text', who: b.id, text: '**Done.** The migration ran.\nAll three tables.' } as never];
    expect(tile(b.id).getAttribute('data-tip-bot')).toBe(b.id);
    const p = previewOf(tile(b.id));
    expect(p?.name).toBe(b.name);
    expect(p?.text).toBe('Done. The migration ran. All three tables.');
    expect(p?.markHTML).toContain('orb-avatar');
  });
  it('is nothing for a bot that has said nothing, so its tile keeps the plain tooltip', () => {
    const b = S.bots[1];
    if (!b) throw new Error('no second bot');
    S.threads[b.id] = []; b.last = null;
    expect(previewOf(tile(b.id))).toBeNull();
    expect(tile(b.id).getAttribute('data-tip')).toBe(b.name);
  });
  it('is nothing for a control whose bot is gone', () => {
    const t = document.createElement('button'); t.setAttribute('data-tip-bot', 'nobody');
    expect(previewOf(t)).toBeNull();
  });
});
