/* Every story, found by file name: `src/lab/stories/<area>/<thing>.stories.ts`, and a v7 kit component's beside it in its folder
   (`src/components/v7/<name>/<name>.stories.ts`), each exporting its story as `default` (or an array of stories). The lab, the checker
   and the coverage gate all read this list. */
import type { Allowance, Story } from './types';

type StoryModule = { default: Story | readonly Story[] };
const own = import.meta.glob<StoryModule>('./stories/**/*.stories.ts', { eager: true });
const kitOwn = import.meta.glob<StoryModule>('../components/v7/*/*.stories.ts', { eager: true });
/* a kit component's stories sort where they always did, as if they were still stories/kit/<name>.stories.ts: the list's order is the
   lab's and the checker's order */
const mods: Record<string, StoryModule> = { ...own, ...Object.fromEntries(Object.entries(kitOwn).map(([k, m]) => ['./stories/kit/' + (k.split('/').pop() ?? k), m])) };

export const STORIES: readonly Story[] = Object.keys(mods).sort().flatMap((k) => {
  const d = mods[k]?.default;
  return d ? (Array.isArray(d) ? d : [d as Story]) : [];
});
export const storyById = (id: string): Story | undefined => STORIES.find((s) => s.id === id);

/** the flat list the checker walks: one row per story and state */
export interface StateRow { story: string; state: string; area: string; kind: string; app: boolean; tags: readonly string[]; width?: number; zoom?: number; allow: Readonly<Record<string, Allowance>>; interact: number; overlay: boolean; board: { url: string; crop?: string } | null }
export function manifest(): StateRow[] {
  return STORIES.flatMap((s) => Object.entries(s.states).map(([name, st]) => {
    const board = st.board ?? s.board ?? null;
    const row: StateRow = { story: s.id, state: name, area: s.area, kind: s.kind, app: !!st.app, tags: st.tags, allow: (st.allow ?? {}) as Record<string, Allowance>, interact: st.interact?.length ?? 0, overlay: !!st.overlay, board: board ? { url: board.url, ...(board.crop ? { crop: board.crop } : {}) } : null };
    if (st.width) row.width = st.width;
    if (st.zoom) row.zoom = st.zoom;
    return row;
  }));
}
