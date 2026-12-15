/* The first run as one journey (e2e builds only, `?firstrun=journey`): the app's mock over the lab's first-run host, so the Sessions
   part starts with no folder (O-S01), a folder can be added, and the hand-off has a boopis bot's part to start (O-H01, O-B01). */
import type { DataProvider } from '../data/provider';
import { store } from '../data/store';
import type { LaunchSettings } from '../data/session-s0';
import type { PlacesSource } from '../data/places';
import { boardFirstRunBots } from './board-fixtures';

export function journeyProvider(p: DataProvider): DataProvider {
  const base = boardFirstRunBots(false)(p), c = base.sessionControls;
  if (!c) return base;
  const launch = store<LaunchSettings>({ ...c.launch.get(), folder: null });
  return {
    ...base, sessions: { ...base.sessions, list: store([]), archived: store([]) },
    /* where bots work as the desktop has it since 11 December (the three places as equals, stories 8a on): nothing is set up yet */
    places: { list: store([]), refresh: () => Promise.resolve() } as unknown as PlacesSource,
    sessionControls: { ...c, launch, setLaunch: (patch) => { launch.set({ ...launch.get(), ...patch }); return null; }, pickFolder: () => Promise.resolve('/home/you/projects/boopis') }
  };
}
