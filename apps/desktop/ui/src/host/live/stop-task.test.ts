import { expect, it, vi } from 'vitest';
import type { GatewayClient } from '../gateway';
import { stopTask } from './stop-task';

const no = (): Promise<never> => Promise.reject(new Error('lost'));
async function press(plugin: () => Promise<unknown>, engine: () => Promise<unknown>): Promise<string[]> {
  const marks: string[] = [];
  stopTask({ requestRaw: vi.fn(plugin), request: vi.fn(engine) } as unknown as GatewayClient, 'gw', { childSession: 'c', subagentId: 's' }, (m) => { marks.push(m); });
  expect(marks).toEqual(['sent']);
  await new Promise((r) => { setTimeout(r, 0); });
  return marks;
}

it('is shown before anything answers, and stays when both were told', async () => {
  expect(await press(() => Promise.resolve({ stopped: true }), () => Promise.resolve({}))).toEqual(['sent', 'held']);
});
it('is taken back when the plugin did not hear it, whatever the engine says', async () => {
  expect(await press(no, () => Promise.resolve({}))).toEqual(['sent', 'missed']);
});
it('holds when the plugin stopped it and the engine did not answer', async () => {
  expect(await press(() => Promise.resolve({ stopped: true }), no)).toEqual(['sent', 'held']);
  expect(await press(() => Promise.resolve({ stopped: false }), no)).toEqual(['sent', 'missed']);
});
