/* The collapsed sidebar (the rail) with a roster and groups of a chosen size: no bots, one, the owner's seven (0.1.9's report,
   23 November 2026: a grey hexagon, a blue flower, a teal circle, an orange diamond, a green square, a purple cloud, a red
   triangle, in name order) or twelve; and no groups, one, the owner's two ("release crew" and "paper past") or five, whose
   sizes run from two members to six (the engine's room size). Bot data, not interface colour. */
import type { DataProvider } from '../data/provider';
import { loadChrome, saveChrome } from '../core/settings';
import type { Bot, Group, GroupMember } from '../data/types';

type Look = { id: string; shape: string; color: string; state: string; attention?: string };
/** the owner's seven, in the order the roster drew them */
const SEVEN: readonly Look[] = [
  { id: 'hex', shape: 'hexagon', color: '#a6a6ab', state: 'sleeping' },
  { id: 'iris', shape: 'flower', color: '#3b82f6', state: 'idle' },
  { id: 'kai', shape: 'circle', color: '#4fc9a8', state: 'working' },
  { id: 'lark', shape: 'diamond', color: '#f5a337', state: 'idle' },
  { id: 'moss', shape: 'squircle', color: '#2fd26a', state: 'speaking' },
  { id: 'nimbus', shape: 'cloud', color: '#9b5cf6', state: 'idle' },
  { id: 'nina', shape: 'triangle', color: '#f23b5a', state: 'needs', attention: 'approval' }
];
/** five more for twelve */
const FIVE: readonly Look[] = [
  { id: 'atlas', shape: 'circle', color: '#efece6', state: 'idle' },
  { id: 'sol', shape: 'star', color: '#e8b04a', state: 'thinking' },
  { id: 'terra', shape: 'drop', color: '#c4834a', state: 'idle' },
  { id: 'vox', shape: 'clover', color: '#6d5cf0', state: 'compute' },
  { id: 'umbra', shape: 'ghost', color: '#1c1c24', state: 'happy' }
];
export type RailBots = 0 | 1 | 7 | 12;
export type RailGroups = 0 | 1 | 2 | 5;
export const railLooks = (n: RailBots): readonly Look[] => [...SEVEN, ...FIVE].slice(0, n === 1 ? 0 : n).concat(n === 1 ? [SEVEN[2]!] : []);
const member = (id: string): GroupMember => ({ id, profile: id, handle: id, name: id });
/** the groups, from the owner's two up: six members, three, then two, four and five */
const GROUPS: ReadonlyArray<{ id: string; name: string; members: readonly string[] }> = [
  { id: 'room-release', name: 'release crew', members: ['kai', 'nina', 'iris'] },
  { id: 'room-paper', name: 'paper past', members: ['kai', 'nina', 'moss', 'iris', 'hex', 'nimbus'] },
  { id: 'room-pair', name: 'pair', members: ['nina', 'lark'] },
  { id: 'room-night', name: 'night desk', members: ['nimbus', 'hex', 'lark', 'moss'] },
  { id: 'room-launch', name: 'the launch review with design, docs and the platform team', members: ['iris', 'moss', 'lark', 'nina', 'hex'] }
];
export const railGroups = (n: RailGroups): ReadonlyArray<{ id: string; name: string; members: readonly string[] }> => GROUPS.slice(0, n);

/** the provider with that roster and those groups; a group keeps members that are no longer bots of the user (one bot left
    of a group of three draws one orb) */
export function railRoster(bots: RailBots, groups: RailGroups) {
  return (p: DataProvider): DataProvider => {
    const tpl = p.bots.snapshot().bots[0] as Bot;
    const roster: Bot[] = railLooks(bots).map((l) => ({ ...tpl, id: l.id, name: l.id, role: l.id + ', on the team', shape: l.shape, color: l.color, state: l.state, attention: l.attention ?? null, activity: '', last: null }));
    const gs: Group[] = railGroups(groups).map((g) => ({ id: g.id, name: g.name, members: g.members.map(member), working: [], busy: false, queued: [] }));
    return {
      ...p,
      bots: { ...p.bots, snapshot: () => ({ bots: roster, threads: Object.fromEntries(roster.map((b) => [b.id, []])) }) },
      waits: { ...p.waits, snapshot: () => [] },
      groups: { ...p.groups, snapshot: () => ({ groups: gs, threads: Object.fromEntries(gs.map((g) => [g.id, []])) }) }
    };
  };
}

/** what is wrong with the rail as drawn (the kit's Rail, DESIGN-SYSTEM.md v7 7): the tiles, then the rule and the rooms' clusters, then
    the foot, top to bottom, nothing over another; every tile's orb (or a room's cluster) centred in its tile, and every tile centred on
    the rail's middle */
export function railProblems(): string[] {
  const out: string[] = [];
  const rail = document.querySelector<HTMLElement>('#hx-rail .k7-rail');
  if (!rail) return ['the rail is not drawn'];
  const box = (e: Element): DOMRect => e.getBoundingClientRect();
  const rr = box(rail), axis = (rr.left + rr.right) / 2;
  const items = [...rail.querySelectorAll<HTMLElement>('.k7-tile, .k7-rail__rule, .k7-rail__foot')];
  let prev: DOMRect | null = null, prevName = '';
  for (const it of items) {
    const r = box(it), name = it.getAttribute('aria-label') ?? (it.classList.contains('k7-rail__foot') ? 'the foot' : 'the rule');
    if (!r.height) { out.push(name + ' takes no room'); continue; }
    if (prev && r.top < prev.bottom - 0.5) out.push(name + ' starts ' + (prev.bottom - r.top).toFixed(1) + 'px over ' + prevName);
    prev = r; prevName = name;
    if (Math.abs((r.left + r.right) / 2 - axis) > 1) out.push(name + ' is ' + ((r.left + r.right) / 2 - axis).toFixed(1) + 'px off the rail\'s middle');
    if (!it.classList.contains('k7-tile')) continue;
    const marks = [...it.querySelectorAll<HTMLElement>('.ui-orb, .ui-stack__more')].map(box).filter((m) => m.width > 0);
    /* a room's "+N" sits beside its orbs (owner test 1, 12: the orbs are on the axis), inside the rail */
    for (const m of [...it.querySelectorAll<HTMLElement>('.k7-rail__more')].map(box)) if (m.right > rr.right + 0.5 || m.left < r.left - 0.5) out.push(name + ': its "+N" leaves the rail');
    if (!marks.length) { out.push(name + ' shows nothing'); continue; }
    const left = Math.min(...marks.map((m) => m.left)), right = Math.max(...marks.map((m) => m.right)), top = Math.min(...marks.map((m) => m.top)), bottom = Math.max(...marks.map((m) => m.bottom));
    /* a bot's orb is on its tile's middle. A room's cluster is where the approved boards put it (kit.js cluster, board 11): its box, 2.5
       orbs wide, is on the tile's middle, and its orbs sit on a 14/20 line inside it, 3.8 px low; so what the orbs cover is up to 4 px
       off the middle, and never outside the tile (checked below) */
    const off = 1;   /* a room's orbs too (owner test 1, 12): their box is the tile's middle */
    if (Math.abs((left + right) / 2 - (r.left + r.right) / 2) > off) out.push(name + ': its orbs are ' + ((left + right) / 2 - (r.left + r.right) / 2).toFixed(1) + 'px off the tile\'s middle');
    if (Math.abs((top + bottom) / 2 - (r.top + r.bottom) / 2) > off) out.push(name + ': its orbs are ' + ((top + bottom) / 2 - (r.top + r.bottom) / 2).toFixed(1) + 'px off the tile\'s middle');
    if (left < r.left - 0.5 || right > r.right + 0.5 || top < r.top - 0.5 || bottom > r.bottom + 0.5) out.push(name + ': its orbs reach outside the tile');
  }
  return out;
}
/** `railProblems` once the page has drawn the rail: the sidebar's change of size settles over a frame or two (more on a loaded
    machine), so it is asked again for up to two seconds and only what stays wrong is returned */
export async function railSettled(): Promise<string[]> {
  const frame = (): Promise<void> => new Promise((r) => { requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); }); });
  let bad: string[] = [];
  for (let i = 0; i < 8; i++) {
    await frame();
    bad = railProblems();
    if (!bad.length) return bad;
    await new Promise((r) => setTimeout(r, 250));
  }
  return bad;
}

/** Settings > Appearance > Rail size as a person would choose it (owner test 1, 12): 'auto', Standard ('a') or Compact ('b'), at any
    window width; `emit` tells the shell, as the settings row does */
export function chooseRailSize(size: 'auto' | 'a' | 'b', emit: (type: string, detail?: unknown) => void): void {
  saveChrome({ ...loadChrome(), rail: size });
  emit('hx:chrome', {});
}
