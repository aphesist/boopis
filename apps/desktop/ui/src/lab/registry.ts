import type { Allowance, Story } from './types';

type StoryModule = { default: Story | readonly Story[] };
const own = import.meta.glob<StoryModule>('./stories/**/*.stories.ts', { eager: true });
const kitOwn = import.meta.glob<StoryModule>('../components/v7/*/*.stories.ts', { eager: true });
const mods: Record<string, StoryModule> = { ...own, ...Object.fromEntries(Object.entries(kitOwn).map(([k, m]) => ['./stories/kit/' + (k.split('/').pop() ?? k), m])) };

export const STORIES: readonly Story[] = Object.keys(mods).sort().flatMap((k) => {
  const d = mods[k]?.default;
  return d ? (Array.isArray(d) ? d : [d as Story]) : [];
});
export const storyById = (id: string): Story | undefined => STORIES.find((s) => s.id === id);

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
