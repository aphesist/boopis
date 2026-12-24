// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { CarefulStep } from '../../data/session-s0';
import { createControls } from './session-controls';
import type { ControlsDeps, LiveControls } from './session-controls';

const FOLDER = '/work/proj', ID = 'new';
interface World { folder: string | null; parameters: string[]; gate: { command: boolean; trusted: boolean }; readFolder: () => Promise<void>; yolo: () => unknown }
let world: World, sent: { method: string; params: Record<string, unknown> }[];
beforeEach(() => { localStorage.clear(); sent = []; world = { folder: FOLDER, parameters: ['source', 'cwd', 'toolsets', 'reasoning'], gate: { command: true, trusted: true }, readFolder: () => Promise.resolve(), yolo: () => 'off' }; });

function make(): LiveControls {
  const requestRaw = async (method: string, params: Record<string, unknown>): Promise<unknown> => {
    sent.push({ method, params });
    if (method === 'config.get') return { value: world.yolo() };
    if (method !== 'plugin.boopis.describe') return {};
    if (!params['cwd']) return { capabilities: ['blank.list'], hx: { ok: true }, approvals: { mode: 'smart' } };
    await world.readFolder();
    return { folder: { cwd: params['cwd'], gate: world.gate }, sandbox: { ok: true } };
  };
  return createControls({
    client: { describe: { session_create: { parameters: world.parameters } }, requestRaw }, defaultFolder: world.folder, pickFolder: null,
    details: { followedId: () => ID, model: () => ({}), unavailable: {}, frontierView: () => null, noModel: () => false, chosen: () => ({}), source: { setGovernance: () => null } },
    gwId: () => null, started: () => false, running: () => false, addLine: () => undefined, continueOn: () => Promise.resolve(null), head: () => null, before: () => null, modelOf: () => ''
  } as unknown as ControlsDeps);
}
const ready = async (pick?: CarefulStep): Promise<LiveControls> => { const c = make(); await c.start(); await c.settled(); if (pick) expect(c.setLaunch({ careful: pick })).toBeNull(); return c; };

describe('what a new session is made with', () => {
  it('no folder, no session', async () => {
    world.folder = null;
    expect((await ready()).createParams(ID)).toHaveProperty('refused');
  });
  it('an effort goes only when one was chosen, and only to an engine that takes it', async () => {
    const c = await ready();
    expect(c.createParams(ID)).toHaveProperty('params');
    expect(c.createParams(ID)).not.toHaveProperty('params.reasoning');
    c.setLaunch({ effort: 'high' });
    expect(c.createParams(ID)).toHaveProperty('params.reasoning', 'high');
    world.parameters = ['source', 'cwd', 'toolsets'];
    const older = await ready();
    older.setLaunch({ effort: 'high' });
    expect(older.createParams(ID)).not.toHaveProperty('params.reasoning');
  });
});

describe('a permission step that needs the folder\'s check', () => {
  it('stands while the folder is still being read, but a start before the answer takes the careful one', async () => {
    let answer: () => void = () => undefined;
    world.readFolder = () => new Promise((r) => { answer = r; });
    const c = make();
    await c.start();
    expect(c.launch.get()).toMatchObject({ careful: 'auto_edits', fellBack: false });
    expect(c.modeParams(ID, 'gw')).toMatchObject({ careful: 'supervised', mode: 'governed' });
    answer();
    await c.settled();
    expect(c.modeParams(ID, 'gw')).toMatchObject({ careful: 'auto_edits' });
  });
});

describe('before a governed session\'s first message', () => {
  it('nothing goes while the engine cannot say whether it approves everything by itself', async () => {
    const c = await ready();
    await expect(c.yoloCheck(ID, 'gw')).resolves.toBeUndefined();
    world.yolo = () => { throw new Error('busy'); };
    await expect(c.yoloCheck(ID, 'gw')).rejects.toThrow(/Nothing was sent/);
  });
});
