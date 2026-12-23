/* The first run as one journey (e2e builds only, `?firstrun=journey`): the app's mock over the lab's first-run host, so the Sessions
   part starts with no folder and asks for none, and the hand-off has a boopis bot's part to start (O-H01, O-B01). */
import type { BotsEvent, DataProvider } from '../data/provider';
import { store } from '../data/store';
import type { LaunchSettings } from '../data/session-s0';
import type { PlacesSource } from '../data/places';
import { boardFirstRunBots } from './board-fixtures';
import { BOOPIS_ID } from '../data/types';
import type { PlanProgress, TeamPlan, TeamPlansSource, ThreadMessage } from '../data/types';

/* the build as a host runs it, for the journey: each action making, then made, a step apart, told as the host's progress events; with
   `?build=fail` the first build fails (every bot not made, the host's report) and the hold to try again builds them */
function hostBuild(plans: TeamPlansSource, fail: boolean): TeamPlansSource {
  const told = new Set<(e: PlanProgress) => void>(), heirs = new Set<(e: { hash: string; retryOf: string }) => void>(), step = 700;
  let failed: TeamPlan | null = null, next: TeamPlan | null = null, tries = 0;
  const run = (p: TeamPlan, ok: boolean): Promise<TeamPlan> => new Promise((done) => {
    p.actions.forEach((a, i) => {
      const e = { hash: p.hash, id: 'a' + String(i), index: i, target: a.target, name: a.target };
      window.setTimeout(() => { for (const f of told) f({ ...e, state: 'making' }); }, step * i + 200);
      window.setTimeout(() => { for (const f of told) f({ ...e, state: ok ? 'made' : 'failed', ...(ok ? {} : { reason: 'boopis could not finish setting up that bot.' }) }); }, step * (i + 1));
    });
    window.setTimeout(() => {
      const names = p.actions.map((a) => a.target);
      done(ok ? { ...p, state: 'applied', result: { summary: 'Made ' + names.join(', ') + '.', made: names.length, failed: 0, skipped: 0, warnings: [], done: names.map((n, i) => ({ id: 'a' + String(i), name: n, kind: 'create_bot', state: 'made' as const, target: n, tookMs: step })) } }
        : { ...p, state: 'failed', report: names.join(', ') + ' could not be made', result: { summary: names.join(', ') + ' could not be made.', made: 0, failed: names.length, skipped: 0, warnings: [], done: names.map((n, i) => ({ id: 'a' + String(i), name: n, kind: 'create_bot', state: 'failed' as const, target: n, tookMs: step, reason: 'boopis could not finish setting up that bot.' })) } });
    }, step * p.actions.length + 300);
  });
  return {
    ...plans,
    list: async () => { const l = await plans.list(); return [...(next ? [next] : []), ...l.map((x) => (failed && x.hash === failed.hash ? failed : x))]; },
    apply: async (hash) => { const p = (await plans.list()).find((x) => x.hash === hash); if (!p) return plans.apply(hash); const r = await run({ ...p, state: 'applying' }, !fail); if (r.state === 'failed') failed = r; return r; },
    retry: async (hash) => { tries++; const p = failed ?? (await plans.list()).find((x) => x.hash === hash); if (!p) throw new Error('That plan is not there any more.'); const { result: _r, ...rest } = p; const fresh: TeamPlan = { ...rest, report: null, hash: p.hash + '-' + String(tries), retryOf: p.hash, state: 'applying' }; next = fresh; for (const f of heirs) f({ hash: fresh.hash, retryOf: p.hash }); const r = await run(fresh, true); next = r; return r; },
    progress: (fn) => { told.add(fn); return () => { told.delete(fn); }; },
    successors: (fn) => { heirs.add(fn); return () => { heirs.delete(fn); }; }
  };
}

function boopisTalks(bots: DataProvider['bots']): DataProvider['bots'] {
  const told = new Set<(e: BotsEvent) => void>(), tell = (e: BotsEvent): void => { for (const f of told) f(e); };
  let said: ThreadMessage[] = [], n = 0, pages = 1;
  const message = (who: string, text: string): ThreadMessage => ({ kind: 'text', id: 'jm' + String(++n), who, t: '', text });
  return {
    ...bots,
    subscribe: (fn) => { told.add(fn); const off = bots.subscribe(fn); return () => { told.delete(fn); off(); }; },
    send: (id, text, via) => {
      if (id !== BOOPIS_ID) { bots.send(id, text, via); return; }
      for (const m of [message('you', text), message(BOOPIS_ID, 'I would start with the tests, then the names.')]) { said.push(m); tell({ type: 'message', botId: id, message: m, streaming: false }); }
    },
    sessions: {
      open: () => Promise.resolve(), fresh: () => undefined, current: () => null,
      older: (id) => {
        if (id !== BOOPIS_ID || !said.length || pages-- <= 0) return Promise.resolve(false);
        said = [...Array.from({ length: 12 }, (_, i) => message(i % 2 ? BOOPIS_ID : 'you', 'Earlier ' + String(i))), ...said];
        tell({ type: 'thread', botId: id, messages: [...said] });
        return Promise.resolve(true);
      }
    }
  };
}

export function journeyProvider(p: DataProvider): DataProvider {
  const base = boardFirstRunBots(false)(p), c = base.sessionControls;
  if (!c) return base;
  /* the folder is kept across a relaunch, as the live controls keep it in settings (host/live/launch-folder.test.ts) */
  const KEY = 'hx.journey.folder', kept = ((): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const launch = store<LaunchSettings>({ ...c.launch.get(), folder: kept });
  const fail = new URLSearchParams(location.search).get('build') === 'fail';
  return {
    ...base, ...(base.teamPlans ? { teamPlans: hostBuild(base.teamPlans, fail) } : {}), sessions: { ...base.sessions, list: store([]), archived: store([]) }, bots: boopisTalks(base.bots),
    /* where bots work as the desktop has it since 11 December (the three places as equals, stories 8a on): nothing is set up yet */
    places: { list: store([]), refresh: () => Promise.resolve(), lend: () => Promise.reject(new Error('not in the journey')) } as unknown as PlacesSource,
    sessionControls: { ...c, launch, setLaunch: (patch) => { launch.set({ ...launch.get(), ...patch }); try { if (patch.folder) localStorage.setItem(KEY, patch.folder); } catch { /* blocked */ } return null; }, pickFolder: () => Promise.resolve('/home/you/projects/boopis') }
  };
}
