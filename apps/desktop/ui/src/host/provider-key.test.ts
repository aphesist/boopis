// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import '../modules/cards';
import type { ProviderState, ProvidersBridge } from './providers-bridge';
import { keyHint } from './provider-key';
import { baseline, state } from './provider-states.fixture';
import { mountProviders } from './providers-view';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const type = (el: HTMLInputElement, v: string): void => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const rowOf = (panel: HTMLElement, label: string): HTMLElement | undefined => [...panel.querySelectorAll<HTMLElement>('.k7-row')].find((r) => r.querySelector('.k7-row__label')?.firstChild?.textContent === label);
function fake(over: Partial<ProvidersBridge>): ProvidersBridge & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls, list: () => { calls.push('list'); return Promise.resolve(baseline()); }, probe: () => Promise.resolve([]),
    checkKey: (way: string) => { calls.push('checkKey:' + way); return Promise.resolve(state(way, 'connected')); }, ...over
  } as never;
}
async function shown(bridge: ProvidersBridge): Promise<HTMLElement> {
  const host = document.body.appendChild(document.createElement('section'));
  await mountProviders(host, { bridge, notify: () => undefined, settle: 0 }).ready;
  return host;
}
beforeEach(() => { document.body.replaceChildren(); });

describe('scene: a provider key in Settings', () => {
  it('a key the provider refuses is said in the form and nothing else changes', async () => {
    const b = fake({ setKey: () => Promise.resolve(state('google.key', 'error', { code: 'hx.provider.key_rejected', detail: 'The provider did not accept that key.' })) });
    const panel = await shown(b);
    (rowOf(panel, 'Gemini API key')?.querySelector('[data-do="key"]') as HTMLElement).click();
    expect(panel.querySelector('.k7-ask__effect')?.textContent).toBe('Saving restarts boopis’s engine.');
    const reads = b.calls.filter((c) => c === 'list').length;
    type(panel.querySelector('input[data-secret]') as HTMLInputElement, 'AIza-made-up');
    (panel.querySelector('[data-action="submit"]') as HTMLElement).click();
    await tick(); await tick(); await tick(30);
    expect(panel.textContent).toContain('The provider did not accept that key.');
    expect(b.calls.filter((c) => c === 'list').length).toBe(reads);
  });

  it('a saved key says what is known of it: not checked, accepted and when, or refused; Check asks the host', async () => {
    const at = new Date(2026, 11, 23, 14, 5).getTime();
    const over: Record<string, Partial<ProviderState>> = {
      'deepseek.key': { status: 'saved' }, 'google.key': { status: 'connected', checked_at: at }
    };
    const b = fake({ list: () => Promise.resolve(baseline().map((s) => ({ ...s, ...over[s.way] }))) });
    const panel = await shown(b);
    const says = (label: string): string => rowOf(panel, label)?.textContent ?? '';
    expect(says('DeepSeek API key')).toContain('Not checked yet');
    expect(says('DeepSeek API key')).toContain('Saved');
    expect(says('DeepSeek API key')).not.toContain('Connected');
    expect(says('Gemini API key')).toMatch(/Accepted 23 Dec,? 14:05/);
    expect(says('Gemini API key')).toContain('Connected');
    expect(keyHint(state('zai.key', 'error', { detail: 'The provider did not accept that key.', checked_at: at }))).toMatch(/did not accept that key\. Checked 23 Dec,? 14:05\./);
    (rowOf(panel, 'DeepSeek API key')?.querySelector('[data-do="check"]') as HTMLElement).click();
    await tick();
    expect(b.calls).toContain('checkKey:deepseek.key');
  });
});
