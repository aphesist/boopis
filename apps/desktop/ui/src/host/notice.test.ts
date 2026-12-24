// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_MISSING, ENGINE_UNREACHED, showStartupFailure } from './notice';
import type { EngineFacts } from './notice';
import { createWindowControls } from './window-controls';
import { engineDetails } from './errors';
import type { WindowAction } from './bindings';

beforeEach(() => { document.body.replaceChildren(); });
const here: () => Promise<EngineFacts> = () => Promise.resolve({ missing: false, command: null });
const gone: () => Promise<EngineFacts> = () => Promise.resolve({ missing: true, command: 'curl -fsSL https://example.invalid/install.sh | bash' });
const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('the startup notice', () => {
  it('covers the window with the window\'s own title bar, says what failed in one sentence with Retry, and shows no code', async () => {
    const calls: WindowAction[] = [];
    const host = { info: () => Promise.resolve({ platform: 'windows' as const, desktop: 'Windows', tiling: false, maximized: false, fullscreen: false }), control: (a: WindowAction) => { calls.push(a); return Promise.resolve(); }, onState: () => Promise.resolve(() => undefined) };
    const retry = vi.fn();
    const err = Object.assign(new Error('The engine did not answer.'), { code: 'hx.engine.incompatible' });
    const root = showStartupFailure(err, { windowControls: createWindowControls({ host, notify: () => undefined }), retry, diagnose: here });
    await settle();
    expect(root.firstElementChild?.getAttribute('data-tauri-drag-region')).toBe('deep');
    const close = root.querySelector<HTMLElement>('.hx-win [data-win="close"]');
    close?.click();
    expect(calls).toEqual(['close']);
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(ENGINE_UNREACHED);
    expect(alert?.getAttribute('data-kit'), 'board S36\'s line').toBe('SystemLine');
    expect(root.textContent, 'no internal code and none of the engine\'s words').not.toMatch(/hx\.|did not answer/);
    expect(root.querySelector('[data-code], [data-reason], [data-kit~="Disclosure"]')).toBeNull();
    expect(alert?.contains(close as Node), 'the alert is the message, not the window\'s buttons').toBe(false);
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Retry');
    expect(button?.disabled).toBe(false);
    button?.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('keeps the code and the engine\'s words for Diagnostics', () => {
    showStartupFailure(Object.assign(new Error('Reinstall to get an engine.'), { code: 'hx.engine.incompatible' }), { diagnose: here });
    expect(engineDetails().at(-1)).toMatchObject({ code: 'hx.engine.incompatible', detail: 'Reinstall to get an engine.' });
  });

  it('with no engine on this computer: one sentence, the install command with Copy, and Check again, as first run says it', async () => {
    const retry = vi.fn();
    const root = showStartupFailure(Object.assign(new Error('x'), { code: 'hx.engine.incompatible' }), { retry, diagnose: gone });
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(ENGINE_MISSING);
    expect(root.querySelector('[data-kit~="Well"]')?.textContent).toContain('install.sh');
    expect(root.querySelector('[data-copy-install]')?.textContent).toContain('Copy');
    expect(root.textContent).not.toMatch(/hx\.engine/);
    expect([...root.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Retry')).toBe(false);
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Check again')?.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('the line is drawn once: never the Retry line first and the install page after it', async () => {
    const root = showStartupFailure(new Error('x'), { diagnose: gone });
    expect(root.querySelector('[role="alert"]'), 'nothing yet while the host is asked').toBeNull();
    await settle();
    expect(root.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('a host that does not answer in time gets the line and Retry', async () => {
    vi.useFakeTimers();
    try {
      const root = showStartupFailure(new Error('x'), { diagnose: () => new Promise<EngineFacts>(() => undefined) });
      await vi.advanceTimersByTimeAsync(900);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Retry');
    } finally { vi.useRealTimers(); }
  });

  it('without a code or words, the line and Retry alone', async () => {
    const root = showStartupFailure(new Error(''), { retry: () => undefined, diagnose: here });
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Retry');
    expect(root.querySelector('[data-kit~="Well"]')).toBeNull();
  });
  it('a host that answers late changes nothing that is already on screen', async () => {
    vi.useFakeTimers();
    try {
      let answer: (f: EngineFacts) => void = () => undefined;
      const root = showStartupFailure(new Error('x'), { diagnose: () => new Promise<EngineFacts>((r) => { answer = r; }) });
      await vi.advanceTimersByTimeAsync(2000);
      const shown = root.querySelector('[role="alert"]');
      expect(shown).not.toBeNull();
      answer({ missing: true, command: 'x' });
      await vi.advanceTimersByTimeAsync(0);
      expect(root.querySelector('[role="alert"]')).toBe(shown);
    } finally { vi.useRealTimers(); }
  });
});
