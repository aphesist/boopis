import { beforeEach, describe, expect, it } from 'vitest';
import { KEYS, writeJSON } from '../../core/settings';
import { launchCanvas } from '../../modules/session/s0';
import type { LaunchView } from '../../modules/session/s0';
import { workLine } from '../../modules/session/turn';
import { transcriptToTurns } from '../map';
import { createControls } from './session-controls';
import { capabilitiesFrom } from './capabilities';
import { READS_ONLY } from './capabilities';
import { EngineDouble, failures, live, META, tick } from './engine-double';

const caps = (gate: { command: boolean; trusted: boolean }) => capabilitiesFrom({
  runtime: { session_create: { parameters: ['cwd', 'toolsets'] } }, unavailable: {}, plugin: { capabilities: [], hx: { ok: true }, approvals: { mode: 'smart' } },
  folder: { folder: { cwd: '/work/proj', gate }, sandbox: { ok: true } }, session: null, frontier: null, launchFolder: '/work/proj', started: false, running: false
}).launch.careful;
const VIEW: LaunchView = { folder: 'calc', model: 'claude-opus-5-6', effort: null, effortTicks: 3, careful: 'supervised', fellBack: true, waiting: [] };
const act = { folder() {}, model() {}, effort() {}, careful() {} };

beforeEach(() => { localStorage.clear(); });

describe('a folder with no gate command', () => {
  it('Supervised says what it cannot do there, and says nothing once the gate is trusted', () => {
    expect(caps({ command: false, trusted: false }).supervised).toEqual({ ok: true, limit: READS_ONLY });
    expect(caps({ command: true, trusted: true }).supervised).toEqual({ ok: true });
    expect(caps({ command: false, trusted: false }).auto_edits.ok).toBe(false);
  });
  it('the canvas says it before the first message', () => {
    expect(launchCanvas({ ...VIEW, limit: READS_ONLY }, act).querySelector('[data-launch-limit]')?.textContent).toBe(READS_ONLY);
    expect(launchCanvas(VIEW, act).querySelector('[data-launch-limit]')).toBeNull();
  });
  it('"recommended" is on a step only where it can run', () => {
    const tag = (recommend: boolean): boolean => (launchCanvas({ ...VIEW, recommend, firstRun: { step: 'careful' } }, act).textContent ?? '').includes('recommended');
    expect(tag(false)).toBe(false);
    expect(tag(true)).toBe(true);
  });
  it('a refused dispatch reads as refused, with why, and the thread offers the way on', async () => {
    const engine = new EngineDouble(); engine.gate = false;
    const p = await live(engine), { id } = p.sessions.create(null);
    p.details.follow(id); p.sessions.send(id, 'hand it to a worker', META); await tick();
    const gw = [...engine.rows.keys()].at(-1) as string;
    engine.event('message.start', gw);
    engine.event('tool.start', gw, { name: 'dispatch' });
    engine.event('tool.complete', gw, { name: 'dispatch', is_error: false, result: JSON.stringify({ status: 'refused', launched: false, reason: 'governed mode needs the gate', code: 'gate_missing' }) });
    engine.event('message.complete', gw, { text: 'I handed it to a worker.', outcome: 'completed' }); await tick();
    const turn = p.sessions.conversation(id).snapshot().turns.at(-1);
    expect(turn?.role === 'assistant' && turn.steps).toMatchObject([{ title: 'dispatch', kind: 'refused', why: 'This project has no gate command.' }]);
    expect(turn?.role === 'assistant' && workLine(turn)).toMatch(/1 call refused$/);
    expect(failures(p, id)).toMatchObject([{ text: READS_ONLY, action: 'careful' }]);
  });
});

describe('a refusal read back after a relaunch', () => {
  it('is still a refusal, and a tool keeps its name', () => {
    const [, turn] = transcriptToTurns([{ role: 'user', text: 'go' }, { role: 'tool', tool_name: 'pack', content: '{"ok": true}' }, { role: 'tool', tool_name: 'dispatch', content: '{"status": "refused", "code": "gate_missing"}' }, { role: 'assistant', text: 'done' }] as never, 'x:');
    expect(turn?.role === 'assistant' && turn.steps).toMatchObject([{ title: 'pack' }, { title: 'dispatch', kind: 'refused', why: 'This project has no gate command.' }]);
  });
});

describe('a folder an earlier build remembered in its short form', () => {
  const start = async (whole: string | null) => {
    writeJSON(KEYS.sessionLaunch, { folder: '~/projects/calc' });
    const c = createControls({ client: { describe: {}, requestRaw: () => Promise.resolve({}) }, details: { followedId: () => 'new', model: () => ({}), unavailable: {}, frontierView: () => null, source: { setGovernance: () => null } }, started: () => false, running: () => false, head: () => null, pickFolder: null, wholeFolder: () => Promise.resolve(whole) } as unknown as Parameters<typeof createControls>[0]);
    await c.start();
    return c.launch.get().folder;
  };
  it('is used whole', async () => { expect(await start('/home/you/projects/calc')).toBe('/home/you/projects/calc'); });
  it('is asked for again when it is gone', async () => { expect(await start(null)).toBeNull(); });
});
