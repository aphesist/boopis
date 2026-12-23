// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const motionFacts = vi.fn();
vi.mock('./bindings', async (orig) => ({ ...(await orig<typeof import('./bindings')>()), commands: { motionFacts: (): unknown => motionFacts() } }));
const { kit } = await import('@boopis/ui');
const { learnMotion } = await import('./motion');

const host = (on: boolean): void => { if (on) Object.assign(window, { __TAURI_INTERNALS__: {} }); else delete (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__']; };
beforeEach(() => { motionFacts.mockReset(); for (const k of ['paint', 'moves', 'movesWhy']) delete document.documentElement.dataset[k]; });
afterEach(() => { host(false); history.replaceState(null, '', '/'); });

describe('which motion the app uses', () => {
  it('moves nothing big until the host has said what paints the window, and when it cannot say', async () => {
    expect(kit.motionInUse()).toEqual({ moves: 'none', why: 'unknown' });
    host(true);
    let answer: (v: unknown) => void = () => undefined;
    motionFacts.mockReturnValue(new Promise((r) => { answer = r; }));
    const learnt = learnMotion();
    expect(kit.motionInUse()).toEqual({ moves: 'none', why: 'unknown' });
    answer({ paint: 'gpu', asked: null });
    await learnt;
    expect(kit.motionInUse()).toEqual({ moves: 'full', why: 'gpu' });
    motionFacts.mockRejectedValue(new Error('no'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await learnMotion();
    expect(kit.motionInUse()).toEqual({ moves: 'none', why: 'unknown' });
  });
  it.each([['cpu', null, 'none', 'cpu'], ['unknown', null, 'none', 'unknown'], ['cpu', 'full', 'full', 'asked'], ['cpu', 'dip', 'dip', 'asked'], ['gpu', 'none', 'none', 'asked']])('painted by %s, asked %s: %s', async (paint, asked, moves, why) => {
    host(true);
    motionFacts.mockResolvedValue({ paint, asked });
    await learnMotion();
    expect(kit.motionInUse()).toEqual({ moves, why });
  });
  it('a page in a browser is painted on the GPU, unless its address says otherwise', async () => {
    await learnMotion();
    expect(kit.motionInUse().moves).toBe('full');
    history.replaceState(null, '', '/?paint=cpu');
    await learnMotion();
    expect(kit.motionInUse()).toEqual({ moves: 'none', why: 'cpu' });
    history.replaceState(null, '', '/?paint=cpu&motion=full');
    await learnMotion();
    expect(kit.motionInUse()).toEqual({ moves: 'full', why: 'asked' });
  });
});
