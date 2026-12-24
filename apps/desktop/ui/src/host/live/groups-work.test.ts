import { beforeEach, describe, expect, it } from 'vitest';
import { open, room, tickAll } from '../../test/fake-rooms';
import type { FakeEngine, Json } from '../../test/fake-rooms';

beforeEach(() => { localStorage.clear(); });

describe('who the room says is at work', () => {
  const crew = (e: FakeEngine): void => { e.rooms.push(room('r1', 'crew', ['atlas', 'nina'])); };
  const working = (g: Awaited<ReturnType<typeof open>>['g']): readonly string[] => g.source.snapshot().groups[0]!.working;
  it('is read again just before a message, so what the person sees is the room as it is', async () => {
    const { e, g } = await open(crew);
    await g.source.open('r1');
    e.push('r1', 'message.member', { member_id: 'atlas', text: 'Said meanwhile.' }, { kind: 'member', id: 'atlas', profile: 'atlas' });
    const from = e.calls.length;
    g.source.send('r1', 'hello');
    await tickAll();
    const after = e.calls.slice(from).map((c) => c.method);
    expect(after.indexOf('groups.log')).toBeGreaterThanOrEqual(0);
    expect(after.indexOf('groups.log')).toBeLessThan(after.indexOf('groups.send'));
    expect(g.source.snapshot().threads['r1']!.map((m) => m.text)).toEqual(['Said meanwhile.', 'hello']);
  });
  it('a member whose answer came after its listed start is not still replying; one that started again is', async () => {
    const { e, g } = await open(crew);
    e.push('r1', 'message.member', { member_id: 'atlas', text: 'Done.' }, { kind: 'member', id: 'atlas', profile: 'atlas' });
    const at = (e.logs['r1']!.at(-1) as Json)['created_at'] as number;
    e.working = true; e.activity = [{ member_id: 'atlas', status: 'running', started_at: at - 5 }];
    await g.source.open('r1'); g.source.send('r1', 'thanks'); await tickAll();
    expect(working(g)).toEqual([]);
    e.activity = [{ member_id: 'atlas', status: 'running', started_at: at + 5 }];
    g.source.send('r1', 'and now?'); await tickAll();
    expect(working(g)).toEqual(['atlas']);
  });
  it('a status the app does not know reads as working', async () => {
    const { e, g } = await open(crew);
    e.working = true; e.activity = [{ member_id: 'atlas', status: 'a_new_word' }, { member_id: 'nina', status: 'queued' }];
    await g.source.open('r1'); g.source.send('r1', 'hello'); await tickAll();
    expect(g.source.snapshot().groups[0]!.activity?.map((a) => a.status)).toEqual(['running', 'queued']);
  });
  it('a lead that kept the message handed nothing to the others', async () => {
    const { e, g } = await open(crew);
    e.push('r1', 'room.assignment', { lead_member_id: 'atlas', member_ids: ['atlas', 'nina'], fallback: true });
    await g.source.open('r1');
    const note = g.source.snapshot().threads['r1']!.at(-1)!;
    expect(note).not.toHaveProperty('handoff');
    expect(note.text).not.toContain('Nina');
  });
});
