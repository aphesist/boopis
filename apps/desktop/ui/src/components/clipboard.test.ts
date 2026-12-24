import { afterEach, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { copyText } from './clipboard';

afterEach(() => { kit.notifyReset(); vi.unstubAllGlobals(); });

it('says "Copied" only when it happened: by the async API, else by the old command, else that copying is blocked', async () => {
  const legacy = vi.fn(() => true), written = vi.fn(() => Promise.resolve());
  Object.defineProperty(document, 'execCommand', { configurable: true, value: legacy });
  vi.stubGlobal('navigator', { clipboard: { writeText: written } });
  expect([await copyText('a'), kit.notifyText(), legacy.mock.calls.length]).toEqual([true, 'Copied', 0]);
  kit.notifyReset();
  written.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
  expect([await copyText('a', 'Path copied'), kit.notifyText()]).toEqual([true, 'Path copied']);
  kit.notifyReset();
  legacy.mockReturnValue(false);
  const [ok, said] = [await copyText('a'), kit.notifyText()];
  expect(ok).toBe(false);
  expect(said).toBe('Copy is blocked here');
});
