import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectProvider } from './select';

const connectLive = vi.hoisted(() => vi.fn());
vi.mock('../host/connect', () => ({ connectLive }));

afterEach(() => { vi.unstubAllEnvs(); });

describe('which provider the app runs on', () => {
  it('live: a failure to connect is the caller\'s to show, never a mock in its place', async () => {
    vi.stubEnv('VITE_DATA_PROVIDER', 'live');
    connectLive.mockRejectedValueOnce(new Error('no engine'));
    await expect(selectProvider()).rejects.toThrow('no engine');
    const live = { info: { live: true } };
    connectLive.mockResolvedValueOnce(live);
    expect(await selectProvider()).toBe(live);
  });
  it('a name it does not know is an error, never a mock', async () => {
    vi.stubEnv('VITE_DATA_PROVIDER', 'lvie');
    await expect(selectProvider()).rejects.toThrow('lvie');
  });
  it('mock: a mock never claims to be live', async () => {
    vi.stubEnv('VITE_DATA_PROVIDER', 'mock');
    expect((await selectProvider()).info.live).toBe(false);
  });
});
