/* The first run's bot part read from the desktop host (ADR-0066): offered only with `onboarding-v1`, each answer passed as given. */
import { describe, expect, it, vi } from 'vitest';
import { onboardingSource } from './onboarding';
import type { OnboardingDeps } from './onboarding';

const deps = (o: Partial<OnboardingDeps> = {}): OnboardingDeps => ({
  capabilities: vi.fn(() => Promise.resolve(['onboarding-v1'])), state: vi.fn(() => Promise.resolve({ capability: 'onboarding-v1', bots: 'todo', answers: {}, plan: null, setup: null })),
  names: vi.fn(() => Promise.resolve({ full: 'Sam Rivera', login: 'sam' })), places: vi.fn(() => Promise.resolve([{ id: 'here', label: 'This computer', hint: 'Works right away, with nothing to download.', recommended: true }])),
  answer: vi.fn(() => Promise.resolve({})), propose: vi.fn(() => Promise.resolve('a'.repeat(64))), connector: vi.fn(() => Promise.resolve({ id: 'github', name: 'GitHub', why: 'kai uses it.' })), ...o
});

describe('the onboarding source', () => {
  it('is there only when the host says onboarding-v1', async () => {
    expect(await onboardingSource(deps({ capabilities: () => Promise.resolve([]) }))).toBeNull();
    expect(await onboardingSource(deps({ capabilities: () => Promise.reject(new Error('no such command')) }))).toBeNull();
    expect(await onboardingSource(deps())).not.toBeNull();
  });
  it('reads the names, the places and the connector as the host says them', async () => {
    const src = await onboardingSource(deps());
    expect(await src?.names()).toEqual({ full: 'Sam Rivera', login: 'sam' });
    expect(await src?.places()).toEqual([{ id: 'here', label: 'This computer', hint: 'Works right away, with nothing to download.', recommended: true }]);
    expect(await src?.connector()).toEqual({ id: 'github', name: 'GitHub', why: 'kai uses it.' });
    expect(src?.setup.get()).toBeNull();
    const bare = await onboardingSource(deps({ names: () => Promise.resolve({ full: null, login: '' }), connector: () => Promise.resolve(null) }));
    expect(await bare?.names()).toEqual({ full: null, login: null });
    expect(await bare?.connector()).toBeNull();
  });
  it('passes each answer as given, and the bot part changes at once', async () => {
    const d = deps(), src = await onboardingSource(d);
    expect(src?.part?.get()).toBe('todo');
    await src?.answer('goals', ['Code and reviews']);
    expect(d.answer).toHaveBeenCalledWith('goals', ['Code and reviews']);
    const later = src?.answer('bots', 'later');
    expect(src?.part?.get()).toBe('later');
    await later;
    expect(d.answer).toHaveBeenLastCalledWith('bots', 'later');
  });
  it('a host that never started the part says so', async () => {
    const src = await onboardingSource(deps({ state: () => Promise.resolve({ bots: null }) }));
    expect(src?.part?.get()).toBeNull();
  });
  it('propose resolves with the plan the host says; a refusal is a sentence', async () => {
    expect(await (await onboardingSource(deps()))?.propose(['Code and reviews'])).toBe('a'.repeat(64));
    const src = await onboardingSource(deps({ propose: () => Promise.reject({ code: 'hx.host.unavailable', message: 'No team came back. Try again.' }) }));
    await expect(src?.propose(['Code'])).rejects.toThrow('No team came back. Try again.');
  });
  it('the setup watch follows the container being fetched (ADR-0067), and a total the host does not know yet is no number', async () => {
    let cb: (() => void) | null = null;
    let setup: unknown = null;
    const d = deps({
      state: () => Promise.resolve({ bots: 'todo', setup }),
      answer: vi.fn(() => Promise.resolve({ setup: { label: 'Downloading the bots\' container', done: 0, total: null } })),
      onPlaceChanged: (f) => { cb = f; return () => undefined; }
    });
    const src = await onboardingSource(d);
    await src?.answer('place', 'container');
    expect(src?.setup.get()).toBeNull();
    setup = { label: 'Downloading the bots\' container', done: 2, total: 5 };
    (cb as unknown as () => void)();
    await new Promise((r) => setTimeout(r, 0));
    expect(src?.setup.get()).toEqual({ label: 'Downloading the bots\' container', done: 2, total: 5 });
  });
});
