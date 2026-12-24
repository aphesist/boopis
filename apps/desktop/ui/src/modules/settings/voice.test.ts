// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { MODEL, fakeSpeech } from '../../lab/settings-fixtures';
import { mountVoice } from './voice';

let host: HTMLElement;
beforeEach(() => { vi.useFakeTimers(); setProvider(createMockProvider({ simulate: false })); host = document.createElement('div'); document.body.replaceChildren(host); });
afterEach(() => { vi.useRealTimers(); });
const flush = async (ms = 0): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };

it('a download is followed while it runs: the row changes with it, and the language stands once the model is ready', async () => {
  let model = MODEL({ state: 'fetching', done: 1_000_000 });
  mountVoice(host, { ...fakeSpeech(), model: () => Promise.resolve(model) });
  await flush();
  expect(host.querySelector('[data-model-state]')?.textContent).toBe('Downloading, 1 of 60 MB');
  model = MODEL({ language: 'English' });
  await flush(600);
  expect(host.querySelector('[data-model-state]')?.textContent).toBe('Ready, 60 MB');
  expect(host.textContent).toContain('English');
  expect(vi.getTimerCount()).toBe(0);
});

it('the same words are not written again: a key half typed stays as the model is read', async () => {
  const s = fakeSpeech({ voice: { provider: 'elevenlabs', localUrl: null } }), v = mountVoice(host, s);
  await flush();
  const mark = document.createElement('i');
  host.append(mark);
  await v.refresh();
  expect(mark.isConnected).toBe(true);
});

it('a voice server on this computer is kept only once it has its address', async () => {
  const s = fakeSpeech();
  mountVoice(host, s);
  await flush();
  host.querySelector<HTMLElement>('[data-select="voice"]')?.click();
  [...document.querySelectorAll<HTMLElement>('.k7-menu [role^="menuitem"]')].find((x) => x.textContent?.includes('A server on this computer'))?.click();
  await flush();
  expect(s.calls).toEqual([]);
  expect(host.querySelector('#hx-voice-url')).not.toBeNull();
});
