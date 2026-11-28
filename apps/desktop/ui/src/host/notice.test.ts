// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { showStartupFailure } from './notice';
import { createWindowControls } from './window-controls';
import type { WindowAction } from './bindings';

beforeEach(() => { document.body.replaceChildren(); });

describe('the startup notice', () => {
  it('covers the window with the window\'s own title bar, says what failed with its code, and retries', async () => {
    const calls: WindowAction[] = [];
    const host = { info: () => Promise.resolve({ platform: 'windows' as const, desktop: 'Windows', tiling: false, maximized: false, fullscreen: false }), control: (a: WindowAction) => { calls.push(a); return Promise.resolve(); }, onState: () => Promise.resolve(() => undefined) };
    const retry = vi.fn();
    const err = Object.assign(new Error('The engine did not answer.'), { code: 'hx.gateway.unreachable' });
    const root = showStartupFailure(err, { windowControls: createWindowControls({ host, notify: () => undefined }), retry });
    expect(root.firstElementChild?.getAttribute('data-tauri-drag-region')).toBe('deep');
    const close = root.querySelector<HTMLElement>('.hx-win [data-win="close"]');
    expect(close?.hidden).toBe(false);
    close?.click();
    expect(calls).toEqual(['close']);
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('boopis could not reach its engine');
    expect(alert?.getAttribute('data-kit'), 'board S36\'s line').toBe('SystemLine');
    expect(root.querySelector('[data-code]')?.textContent, 'the code as small text, no chip').toBe('hx.gateway.unreachable');
    expect(root.querySelector('[data-kit~="InlineChip"]')).toBeNull();
    const details = root.querySelector('[data-kit~="Disclosure"]');
    expect(details?.querySelector('.k7-disc__sum')?.textContent).toBe('Details');
    expect(details?.querySelector('[aria-expanded]')?.getAttribute('aria-expanded'), 'the engine\'s words wait behind Details').toBe('false');
    expect(details?.querySelector('[data-reason]')?.textContent).toBe('The engine did not answer.');
    expect(alert?.contains(close as Node), 'the alert is the message, not the window\'s buttons').toBe(false);
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Retry');
    expect(button?.disabled).toBe(false);
    button?.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('without a code or words, the line and Retry alone', () => {
    const root = showStartupFailure(new Error(''), { retry: () => undefined });
    expect(root.querySelector('[data-code]')).toBeNull();
    expect(root.querySelector('[data-kit~="Disclosure"]')).toBeNull();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Retry');
  });
});
