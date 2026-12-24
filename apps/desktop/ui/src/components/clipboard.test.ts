import { afterEach, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { copyText } from './clipboard';

afterEach(() => { kit.notifyReset(); vi.unstubAllGlobals(); });

it('says that it copied only when it did: by the async API, else by the old command, else something else', async () => {
  const legacy = vi.fn(() => true), written = vi.fn(() => Promise.resolve());
  Object.defineProperty(document, 'execCommand', { configurable: true, value: legacy });
  vi.stubGlobal('navigator', { clipboard: { writeText: written } });
  expect(await copyText('a')).toBe(true); const copied = kit.notifyText();
  expect(copied).not.toBe(''); expect(legacy).not.toHaveBeenCalled();
  kit.notifyReset();
  written.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
  expect([await copyText('a', 'Path copied'), kit.notifyText()]).toEqual([true, 'Path copied']);
  kit.notifyReset();
  legacy.mockReturnValue(false);
  const [ok, said] = [await copyText('a'), kit.notifyText()];
  expect(ok).toBe(false);
  expect(said).not.toBe(''); expect(said).not.toBe(copied);
});
