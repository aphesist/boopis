// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { planView } from './free-tier';
import { ladderRows, mountModels } from './models-tab';
import type { ModelsDeps } from './models-tab';
import { baseline } from './provider-states.fixture';
import type { ProvidersBridge } from './providers-bridge';

describe('what Settings > Models reads', () => {
  it('a ladder that could not be read is said in the reason\'s words, with no tier filled in', () => {
    expect(ladderRows({ error: 'why it was not read' })).toEqual([expect.objectContaining({ sub: 'why it was not read' })]);
  });
  it('looks for programs on this computer again each time the page is shown again', async () => {
    let probes = 0;
    const providers = { list: () => Promise.resolve(baseline()), probe: () => { probes++; return Promise.resolve([]); } } as unknown as ProvidersBridge;
    const no = (): Promise<never> => Promise.reject(new Error('not read'));
    const page = await mountModels(document.createElement('div'), { plan: () => Promise.resolve(planView({ status: null, options: null, limit: null }, 0)), ladder: no, change: no, closeSettings: () => undefined, notify: () => undefined, providers } as unknown as ModelsDeps);
    await new Promise((r) => setTimeout(r, 0));
    const was = probes;
    await page.refresh();
    expect(probes).toBe(was + 1);
  });
});
