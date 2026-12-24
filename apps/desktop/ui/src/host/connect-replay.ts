import type { DataProvider } from '../data/provider';
import { GatewayClient } from './gateway';
import { createLiveProvider } from './live-provider';
import { ReplayHost, ReplaySecrets, loadFrames } from './replay';
import type { RecordedFrame } from './replay';

export async function connectReplay(name: string, present?: (frames: readonly RecordedFrame[]) => readonly RecordedFrame[]): Promise<DataProvider> {
  const frames = await loadFrames(name);
  const host = new ReplayHost(present ? present(frames) : frames);
  (window as unknown as Record<string, unknown>)['__hxReplay'] = host;
  const secrets = new ReplaySecrets();
  (window as unknown as Record<string, unknown>)['__hxReplaySecrets'] = secrets;
  const client = new GatewayClient(host);
  await client.connect();
  return createLiveProvider({ client, secrets });
}
