import { describe, expect, it } from 'vitest';
import type { Attached } from '../../data/types';
import { stageAttachments } from './attachments';

const file = (name: string, kind: Attached['kind'] = 'file'): Attached => ({ name, kind, path: '/home/u/' + name });

describe('the files of a message', () => {
  it('are all attached or the send stops, saying which one was not', async () => {
    for (const kind of ['file', 'image'] as const) {
      const fails = (_m: string, p: Record<string, unknown>): Promise<unknown> => (p['path'] === '/home/u/plan.md' ? Promise.reject(new Error('too large')) : Promise.resolve({ ref_text: '@file:' + String(p['path']) }));
      const said = await stageAttachments(fails, 'gw', [file('notes.md'), file('plan.md', kind)]).catch((e: unknown) => e);
      expect(said, kind).toBeInstanceOf(Error);
      const words = (said as Error).message;
      expect(['plan.md', 'too large', 'notes.md'].map((x) => words.includes(x)), kind).toEqual([true, true, false]);
    }
  });
  it('and one the engine took without saying where counts as not attached', async () => {
    await expect(stageAttachments(() => Promise.resolve({}), 'gw', [file('notes.md')])).rejects.toThrow('notes.md');
  });
  it('a stopped send takes back the pictures it had queued, or they would go with the next message', async () => {
    const asked: string[] = [];
    const request = (m: string, p: Record<string, unknown>): Promise<unknown> => { asked.push(m + ' ' + String(p['path'])); return p['path'] === '/home/u/b' ? Promise.reject(new Error('no')) : Promise.resolve({}); };
    await expect(stageAttachments(request, 'gw', [file('a', 'image'), file('b', 'image')])).rejects.toThrow();
    expect(asked.at(-1)).toBe('image.detach /home/u/a');
  });
});
