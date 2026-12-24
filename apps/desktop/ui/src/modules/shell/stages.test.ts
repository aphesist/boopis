// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { state } from '../../core/state';
import { emit, on, resetBus } from '../../core/bus';
import { beforeEvent, mountRest, mountShown, mountSide, mountStaged, NEEDS, shownNow, veiled, waiting, wireIntent } from './stages';

const at = (tab: 'session' | 'bots', left: 'open' | 'rail' | 'closed', right: 'open' | 'closed'): string[] => {
  Object.assign(state, { tab, left, right });
  return [...shownNow()].sort();
};

describe('the slots the state shows', () => {
  it('follow the tab, the sidebar and the details pane', () => {
    expect(at('session', 'open', 'closed')).toEqual(['dock', 'session', 'session-list']);
    expect(at('session', 'rail', 'open')).toEqual(['bots-list', 'dock', 'session', 'session-right']);
    expect(at('bots', 'open', 'open')).toEqual(['bots', 'bots-list', 'dock']);
    expect(at('bots', 'closed', 'closed')).toEqual(['bots', 'dock']);
  });
});

describe('mountStaged', () => {
  it('booted on Sessions: mounts what is shown at once, the dock first; each other part only on its own first need', () => {
    at('session', 'open', 'closed');
    const order: string[] = [], prepared: string[] = [];
    mountStaged((n) => { order.push(n); }, (n) => { prepared.push(n); });
    expect(order).toEqual(['dock', 'session-list', 'session']);
    expect(prepared).toEqual(['bots-list', 'bots', 'session-right']);
    mountSide(NEEDS.get('hx:open-panel') ?? 'details');
    mountSide(NEEDS.get('hx:session-select') ?? 'session');
    expect(order.slice(3)).toEqual(['session-right']);
    expect(waiting('bots')).toBe(true);
    mountShown();
    expect(order.length).toBe(4);
    at('bots', 'open', 'closed');
    mountShown();
    expect(order.slice(4)).toEqual(['bots-list', 'bots']);
    expect(waiting()).toBe(false);
  });
  it('booted on Bots: a bot event mounts nothing more; the Sessions side mounts on its first need', () => {
    at('bots', 'open', 'closed');
    const order: string[] = [];
    mountStaged((n) => { order.push(n); }, () => undefined);
    expect(order).toEqual(['dock', 'bots-list', 'bots']);
    mountSide(NEEDS.get('hx:bot-select') ?? 'bots');
    expect(order.length).toBe(3);
    mountSide(NEEDS.get('hx:session-select') ?? 'session');
    expect(order.slice(3)).toEqual(['session-list', 'session']);
    mountRest();
    expect(order.slice(5)).toEqual(['session-right']);
  });
});

describe('a part’s first need', () => {
  it('is never a change a module makes while it mounts', () => {
    at('session', 'open', 'closed');
    const order: string[] = [];
    mountStaged((n) => { order.push(n); if (n === 'bots') mountSide('details'); }, () => undefined);
    mountSide('bots');
    expect(order[0]).toBe('dock');
    expect(order).toContain('bots');
    expect(order).not.toContain('details');
    expect(waiting('details')).toBe(true);
    mountRest();
  });
  it('is the pointer or the focus on the other tab, before the click; its own tab mounts nothing', () => {
    at('session', 'open', 'closed');
    const order: string[] = [], app = document.createElement('div');
    app.innerHTML = '<button id="hx-tab-session"></button><button id="hx-tab-bots"></button>';
    mountStaged((n) => { order.push(n); }, () => undefined);
    wireIntent(app);
    app.querySelector('#hx-tab-session')?.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(order).not.toContain('bots');
    app.querySelector('#hx-tab-bots')?.dispatchEvent(new Event('focusin', { bubbles: true }));
    expect(order).toContain('bots');
    mountRest();
  });
});

describe('a session details request on Bots (1770412d)', () => {
  it('mounts nothing there, and is sent again once Sessions shows the pane', async () => {
    resetBus();
    at('bots', 'open', 'open');
    const order: string[] = [];
    mountStaged((n) => { order.push(n); }, () => undefined);
    const got: string[] = [];
    on('hx:open-panel', (d) => { got.push(d.panel + ':' + String(d.from)); });
    beforeEvent('hx:open-panel', { panel: 'context', from: 'shell' });
    expect(order).toEqual(['dock', 'bots-list', 'bots']);
    at('session', 'open', 'open');
    mountShown();
    expect(order.slice(3)).toEqual(['session-list', 'session', 'session-right']);
    await Promise.resolve();
    expect(got).toEqual(['context:shell']);
    resetBus();
  });
});

describe('a deferred details request, superseded', () => {
  const ask = (panel: string, from: string): void => { beforeEvent('hx:open-panel', { panel, from }); emit('hx:open-panel', { panel, from }); };
  it('Open context on Bots, then a diff clicked on Sessions: the pane stays on Changes', async () => {
    resetBus();
    at('bots', 'open', 'closed');
    mountStaged(() => undefined, () => undefined);
    const got: string[] = [];
    on('hx:open-panel', (d) => { got.push(d.panel + ':' + String(d.from)); });
    beforeEvent('hx:open-panel', { panel: 'context', from: 'shell' });
    at('session', 'open', 'closed'); mountShown();
    ask('changes', 'session');
    at('session', 'open', 'open'); mountShown();
    await Promise.resolve();
    expect(got).toEqual(['changes:session']);
    resetBus();
  });
  it('the pane mounted by the switch, and a diff clicked before the replay: no replay', async () => {
    resetBus();
    at('bots', 'open', 'open');
    mountStaged(() => undefined, () => undefined);
    const got: string[] = [];
    on('hx:open-panel', (d) => { got.push(d.panel + ':' + String(d.from)); });
    beforeEvent('hx:open-panel', { panel: 'context', from: 'shell' });
    at('session', 'open', 'open'); mountShown();
    ask('changes', 'session');
    await Promise.resolve();
    expect(got).toEqual(['changes:session']);
    resetBus();
  });
});

describe('a deferred details request, replayed only by the change that mounts the pane', () => {
  it('the pane mounted otherwise (the lab mountRest): a later switch to Sessions sends nothing', async () => {
    resetBus();
    at('bots', 'open', 'open');
    mountStaged(() => undefined, () => undefined);
    const got: string[] = [];
    on('hx:open-panel', (d) => { got.push(d.panel); });
    beforeEvent('hx:open-panel', { panel: 'context', from: 'shell' });
    mountRest();
    at('session', 'open', 'open'); mountShown();
    await Promise.resolve();
    expect(got).toEqual([]);
    resetBus();
  });
});

describe('veiled', () => {
  it('when boot throws: shows the app at once, motion on, hx:ready sent, and passes the error on', () => {
    const app = document.createElement('div'); app.className = 'is-booting';
    let ready = 0;
    on('hx:ready', () => { ready++; });
    expect(() => veiled(app, () => { throw new Error('boom'); })).toThrow('boom');
    expect([app.classList.contains('is-veiled'), app.classList.contains('is-booting'), ready]).toEqual([false, false, 1]);
    resetBus();
    veiled(app, () => undefined);
    expect(app.classList.contains('is-veiled')).toBe(true);
  });
});
