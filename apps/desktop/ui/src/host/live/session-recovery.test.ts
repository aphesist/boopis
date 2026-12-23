import { beforeEach, describe, expect, it } from 'vitest';
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import type { LiveProvider } from '../live-provider';
import { EngineDouble, failures, live, META, texts, tick } from './engine-double';

let engine: EngineDouble;
let p: LiveProvider;
const submitted = (): unknown[] => engine.sent.filter((s) => s.frame['method'] === 'prompt.submit').map((s) => (s.frame['params'] as { text: string }).text);
async function started(text = 'which tools do you have', answer = 'pack and exec'): Promise<{ id: string; gw: string }> {
  const { id } = p.sessions.create(null);
  p.details.follow(id);
  p.sessions.send(id, text, META);
  await tick();
  const gw = [...engine.rows.keys()].at(-1) as string;
  engine.say(gw, answer);
  await tick();
  return { id, gw };
}
beforeEach(async () => { localStorage.clear(); engine = new EngineDouble(); p = await live(engine); });

describe('the engine dies under an open session', () => {
  it('a session made in this run takes the next message once the engine is back', async () => {
    const { id } = await started();
    engine.die(); await tick(); engine.back(); await tick();
    p.sessions.send(id, 'what do you think now', META);
    await tick();
    expect(submitted()).toEqual(['which tools do you have', 'what do you think now']);
    expect(failures(p, id)).toEqual([]);
    expect(texts(p, id)).toEqual(['which tools do you have', 'pack and exec', 'what do you think now']);
  });
  it('a message sent while the engine is away stays, says so, and goes with Retry as the same message', async () => {
    const { id } = await started();
    engine.die(); await tick();
    const send = engine.send.bind(engine);
    engine.send = () => Promise.reject({ code: 'hx.engine.unavailable', message: 'boopis\'s engine is not answering.' });
    p.sessions.send(id, 'are you there', META);
    await tick();
    const [line] = failures(p, id);
    expect(line).toMatchObject({ text: 'Not sent. boopis\'s engine is not answering.', action: 'retry' });
    expect(texts(p, id).at(-1)).toBe('are you there');
    engine.send = send; engine.back(); await tick();
    expect(p.sessions.resend?.(id, line?.unsent as string)).toBe(true);
    await tick();
    expect(submitted().at(-1)).toBe('are you there');
    expect(failures(p, id)).toEqual([]);
    expect(texts(p, id).filter((t) => t === 'are you there')).toHaveLength(1);
  });
  it('a turn that was running is said to be cut off, and the messages after it are not held up behind it', async () => {
    const { id, gw } = await started();
    p.sessions.send(id, 'take your time', META); await tick();
    engine.event('message.start', gw); await tick();
    engine.pending = [{ admission_id: 'a1', status: 'unknown', execution_generation: 2 }];
    engine.die(); await tick(); engine.back(); await tick();
    expect(engine.resolved).toEqual([{ session_id: gw, admission_id: 'a1', execution_generation: 2 }]);
    expect(failures(p, id)).toMatchObject([{ text: 'boopis\'s engine stopped before this was answered.', action: 'retry' }]);
  });
  it('a permission step the engine forgot is set again before anything is sent', async () => {
    const { id, gw } = await started();
    (engine.rows.get(gw) as { careful: string | null }).careful = null;
    engine.die(); await tick(); engine.back(); await tick();
    p.sessions.send(id, 'go on', META); await tick();
    expect(engine.rows.get(gw)?.careful).toBe('auto_edits');
    expect(submitted().at(-1)).toBe('go on');
  });
  it('a session refused because it is not attached is attached and the message goes, with no word to the person', async () => {
    const { id } = await started();
    engine.attached.clear();
    p.sessions.send(id, 'go on', META); await tick();
    expect(submitted().filter((t) => t === 'go on')).toHaveLength(2);
    expect(failures(p, id)).toEqual([]);
  });
});

describe('a send the engine refuses', () => {
  it('a folder that is not there says so and offers another, which sends the message', async () => {
    p = await live(engine = new EngineDouble(), '/work/gone');
    const { id } = p.sessions.create(null);
    p.details.follow(id);
    p.sessions.send(id, 'hello', META); await tick();
    const [line] = failures(p, id);
    expect(line).toMatchObject({ text: 'Not sent, as that folder could not be opened.', action: 'folder' });
    expect(p.sessionControls?.setLaunch({ folder: '/work/proj' })).toBeNull();
    p.sessions.resend?.(id, line?.unsent as string); await tick();
    expect(submitted()).toEqual(['hello']);
    expect(failures(p, id)).toEqual([]);
  });
});

describe('the step of one session', () => {
  it('is that session\'s: a later one starts on the default, which Settings still shows', async () => {
    const a = p.sessions.create(null);
    p.details.follow(a.id);
    expect(await p.sessionControls?.setCareful('full')).toBeNull();
    expect(p.sessionControls?.launch.get().careful).toBe('full');
    expect(readJSON<{ careful?: string }>(KEYS.sessionLaunch)?.careful).toBeUndefined();
    const b = p.sessions.create(null);
    p.details.follow(b.id); await tick();
    expect(p.sessionControls?.launch.get().careful).toBe('auto_edits');
  });
  it('a folder that cannot be read is asked about once, not without end, and again when the person comes back', async () => {
    let asked = 0;
    const answer = engine.autoReply;
    engine.autoReply = (f) => { if (f['method'] === 'plugin.boopis.describe' && (f['params'] as { cwd?: string }).cwd) { if (++asked > 20) return; engine.error(f['id'], -32000, 'down'); } else answer?.(f); };
    p = await live(engine);
    p.details.follow(p.sessions.create(null).id); await tick(40);
    expect(asked).toBeLessThan(5);
    const before = asked;
    window.dispatchEvent(new Event('focus')); await tick();
    expect(asked).toBeGreaterThan(before);
  });
  it('a gate trusted while the window was away is seen when the person comes back', async () => {
    engine.gate = false;
    p = await live(engine);
    const a = p.sessions.create(null);
    p.details.follow(a.id); await tick();
    expect(p.sessionControls?.capabilities.get().launch.careful.auto_edits.ok).toBe(false);
    engine.gate = true;
    window.dispatchEvent(new Event('focus')); await tick();
    expect(p.sessionControls?.capabilities.get().launch.careful.auto_edits.ok).toBe(true);
  });
  it('a default changed in Settings is what an untouched new session starts on', async () => {
    const a = p.sessions.create(null);
    p.details.follow(a.id); await tick();
    writeJSON(KEYS.sessionLaunch, { careful: 'auto' });
    p.sessionControls?.setLaunch({});
    expect(p.sessionControls?.launch.get().careful).toBe('auto');
  });
});

describe('a session switched across the Full access line', () => {
  const rows = (): string[] => p.sessions.list.get().filter((s) => !s.draft).map((s) => s.title);
  it('keeps its name, its place and its thread, and nothing of the engine\'s change is a second session', async () => {
    const { id, gw } = await started();
    (engine.rows.get(gw) as { title: string }).title = 'which tools do you have';
    engine.add('local-aaaa', 'a later one', 5000);
    engine.emit({ jsonrpc: '2.0', method: 'event', params: { type: 'sessions.changed' } }); await tick();
    expect(rows()).toEqual(['a later one', 'which tools do you have']);
    expect(await p.sessionControls?.setCareful('full')).toBeNull();
    engine.emit({ jsonrpc: '2.0', method: 'event', params: { type: 'sessions.changed' } }); await tick();
    expect(rows()).toEqual(['a later one', 'which tools do you have']);
    expect(p.sessions.archived.get()).toEqual([]);
    expect(p.sessions.list.get().some((s) => s.id === id)).toBe(true);
  });
  it('says after a relaunch that a call before the switch was refused, and why', async () => {
    const { gw } = await started('one', 'first answer');
    expect(await p.sessionControls?.setCareful('full')).toBeNull();
    const child = [...engine.rows.keys()].at(-1) as string;
    (engine.rows.get(gw) as { messages: unknown[] }).messages = [{ role: 'user', text: 'one', row_id: 1 }, { role: 'tool', name: 'dispatch', tool_call_id: 'c1', row_id: 2 }, { role: 'assistant', text: 'first answer', row_id: 3 }];
    engine.refused = [{ tool_call_id: 'c1', tool: 'dispatch', code: 'gate_missing' }];
    Object.assign(engine.add('local-now', 'alone', 9000), { messages: [{ role: 'user', text: 'one', row_id: 1 }, { role: 'tool', name: 'dispatch', tool_call_id: 'c1', row_id: 2, content: '{"error": "it runs the governed cascade"}' }] });
    p = await live(engine);
    p.sessions.conversation(child); p.details.follow(child); await tick(30);
    p.sessions.conversation('local-now'); await tick(30);
    const alone = p.sessions.conversation('local-now').snapshot().turns.find((t) => t.role === 'assistant');
    const turn = p.sessions.conversation(child).snapshot().turns.find((t) => t.role === 'assistant');
    for (const t of [turn, alone]) expect(t?.role === 'assistant' && t.steps).toMatchObject([{ kind: 'refused', why: 'This project has no gate command.' }]);
  });
  it('is one thread after a relaunch too, and a second switch carries all of it', async () => {
    const { gw } = await started('one', 'first answer');
    (engine.rows.get(gw) as { title: string }).title = 'my work';
    engine.emit({ jsonrpc: '2.0', method: 'event', params: { type: 'sessions.changed' } }); await tick();
    expect(await p.sessionControls?.setCareful('full')).toBeNull();
    const child = [...engine.rows.keys()].at(-1) as string;
    (engine.rows.get(child) as { messages: unknown[] }).messages = [{ role: 'user', text: 'two', row_id: 1 }, { role: 'assistant', text: 'second answer', row_id: 2 }];
    p = await live(engine);
    expect(rows()).toEqual(['my work']);
    expect(p.sessions.archived.get()).toEqual([]);
    p.sessions.conversation(child); p.details.follow(child); await tick(30);
    expect(texts(p, child)).toEqual(['one', 'first answer', 'two', 'second answer']);
    expect(await p.sessionControls?.setCareful('supervised')).toBeNull();
    const arm = engine.last('plugin.boopis.continue.arm')?.['params'] as { rows: { text: string }[] };
    expect(arm.rows.map((r) => r.text)).toEqual(['one', 'first answer', 'two', 'second answer']);
    expect(rows()).toEqual(['my work']);
  });
  it('opened while the engine restarts under the app, it is whole once the engine is back', async () => {
    await started('one', 'first answer');
    expect(await p.sessionControls?.setCareful('full')).toBeNull();
    const child = [...engine.rows.keys()].at(-1) as string;
    (engine.rows.get(child) as { messages: unknown[] }).messages = [{ role: 'user', text: 'two', row_id: 1 }, { role: 'assistant', text: 'second answer', row_id: 2 }];
    p = await live(engine);
    engine.chainFails = true;
    p.sessions.conversation(child); p.details.follow(child); await tick(30);
    engine.chainFails = false; engine.die(); await tick(); engine.back(); await tick(30);
    expect(texts(p, child)).toEqual(['one', 'first answer', 'two', 'second answer']);
  });
  it('a renamed session keeps the new name in the engine', async () => {
    const { id, gw } = await started();
    p.sessions.rename(id, 'the calc work'); await tick();
    expect(engine.rows.get(gw)?.title).toBe('the calc work');
  });
});
