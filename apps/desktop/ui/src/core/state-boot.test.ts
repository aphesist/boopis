import { afterEach, describe, expect, it, vi } from 'vitest';

const WIDE = window.innerWidth;
async function boot(width: number, saved?: Record<string, unknown>): Promise<typeof import('./state')> {
  vi.resetModules();
  localStorage.clear();
  if (saved) localStorage.setItem('hx.v6.shell', JSON.stringify(saved));
  window.innerWidth = width;
  return import('./state');
}
const stored = (): Record<string, unknown> => JSON.parse(localStorage.getItem('hx.v6.shell') ?? '{}') as Record<string, unknown>;

afterEach(() => { window.innerWidth = WIDE; localStorage.clear(); vi.resetModules(); });

describe('the sidebar at start', () => {
  it('follows the window until the person sets it: closed on a phone, a rail when narrow, else open', async () => {
    expect((await boot(400)).state.left).toBe('closed');
    expect((await boot(800)).state.left).toBe('rail');
    expect((await boot(1400)).state.left).toBe('open');
  });
  it('takes a stored choice only when the person made it', async () => {
    expect((await boot(1400, { left: 'closed', leftBy: 'user' })).state.left).toBe('closed');
    expect((await boot(1400, { left: 'closed' })).state.left).toBe('open');
  });
  it('never starts a stored open sidebar or details panel as an overlay over the work', async () => {
    const s = await boot(800, { left: 'open', leftBy: 'user', right: 'open' });
    expect(s.state.left).toBe('rail');
    expect(s.state.right).toBe('closed');
    expect((await boot(1400, { left: 'open', leftBy: 'user', right: 'open' })).state.right).toBe('open');
  });
});

describe('the sidebar while the window changes', () => {
  it('follows the width while nobody chose, and only then is it left out of what is stored', async () => {
    const s = await boot(400);
    s.followWindowWidth(1400, 400);
    expect(s.state.left).toBe('open');
    expect(stored()).not.toHaveProperty('left');
    s.setState({ left: 'closed' });
    expect(stored()).toMatchObject({ left: 'closed', leftBy: 'user' });
    s.followWindowWidth(1300, 1400);
    expect(s.state.left).toBe('closed');
  });
  it('one the person opened does not become an overlay by itself: it goes back to following', async () => {
    const s = await boot(1400);
    s.setState({ left: 'rail' });
    s.setState({ left: 'open' });
    s.followWindowWidth(800, 1400);
    expect(s.state.left).toBe('rail');
    s.followWindowWidth(1400, 800);
    expect(s.state.left).toBe('open');
  });
  it('the page has the new state before anyone hears of it, and what follows it comes after', async () => {
    const s = await boot(1400), { on } = await import('./bus');
    const order: string[] = [];
    s.setStateHooks({ apply: () => { order.push('applied'); }, after: () => { order.push('after'); } });
    on('hx:state', () => { order.push('event'); });
    s.setState({ right: 'open' });
    expect(order).toEqual(['applied', 'event', 'after']);
  });
});
