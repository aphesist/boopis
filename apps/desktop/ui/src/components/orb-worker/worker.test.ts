// @vitest-environment node
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { WORK } from '../orb-states';
import { REST_REACTION } from '../orb-pose';
import type { FromWorker, ToWorker } from './protocol';

vi.mock('../../../vendor/orb-avatar.min.js?url', () => ({ default: join(process.cwd(), 'vendor', 'orb-avatar.min.js') }));

const said: FromWorker[] = [];
const scope = { postMessage: (m: FromWorker): void => { said.push(m); }, onmessage: null as ((e: { data: ToWorker[] }) => void) | null };
const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? null : () => ({ addColorStop: () => undefined })), set: () => true });
class Canvas { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; } getContext(): unknown { return ctx; } }
const later = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

beforeAll(async () => {
  Object.assign(globalThis, { self: scope, OffscreenCanvas: Canvas });
  await import('./worker');
  scope.onmessage?.({ data: [{ t: 'init', dpr: 1, reduced: false, dark: true }] });
  await vi.waitFor(() => { expect(said).not.toHaveLength(0); });
});

describe('the orb worker', () => {
  it('defines the rest pose and the working face before it answers, as the page does where it draws the orbs itself', () => {
    const ready = said.find((m) => m.t === 'ready');
    expect(ready).toMatchObject({ ok: true });
    const reactions = ready && 'statics' in ready ? ready.statics?.reactions : [];
    expect(reactions).toEqual(expect.arrayContaining([REST_REACTION, WORK]));
  });
  it('says an orb is drawn in a task after the one that drew it, when its frame is the page\'s', async () => {
    const drawn = (): number => said.filter((m) => m.t === 'drawn').length;
    scope.onmessage?.({ data: [
      { t: 'make', id: 1, canvas: new Canvas(1, 1) as unknown as OffscreenCanvas, attrs: { size: '28' }, style: { color: 'rgb(0, 0, 0)', particle: '', spark: '' }, dock: false },
      { t: 'size', id: 1, w: 28 }
    ] });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(drawn()).toBe(0);
    await later();
    expect(drawn()).toBe(1);
  });
});
