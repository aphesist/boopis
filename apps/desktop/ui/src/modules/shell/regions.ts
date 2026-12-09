/* Regions (F6, go to), the things that need you (F8), and the go-to leader (mod+G, or g outside text fields).
   The shell focuses a region's default target and remembers the last focused element of each region (KEYMAP section 3). */
import { emit } from '../../core/bus';
import { $, esc, waitKey } from '../../core/dom';
import { getDockApi, needsOf } from '../../core/registry';
import { setState, state } from '../../core/state';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { RegionName } from '../../core/bus';
import type { Tab } from '../../core/types';
import { els, sh } from './ctx';
import { updateTitle } from './attention';

export const REGION_ORDER: readonly RegionName[] = ['bar', 'list', 'messages', 'composer', 'panel', 'dock'];
export const REGION_NAME: Record<RegionName, string> = { bar: 'Title bar', list: 'Sidebar list', messages: 'Conversation', composer: 'Composer', panel: 'Details panel', dock: 'Dock' };
const lastInRegion: Partial<Record<RegionName, Element>> = {};
export const visible = (n: Element | null | undefined): n is HTMLElement => !!n && n.isConnected && n.getClientRects().length > 0 && !n.closest('[inert]') && !n.closest('[hidden]');
export const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const activeView = (): HTMLElement | null => document.getElementById('hx-view-' + state.tab);
function composerIn(view: HTMLElement | null): HTMLElement | null {
  if (!view) return null;
  return [...view.querySelectorAll<HTMLElement>('[data-hx-focus="composer"], textarea, [contenteditable="true"], [role="textbox"]')].find(visible) ?? null;
}
export function panelRoot(): HTMLElement | null {
  if (state.tab === 'session') return state.right === 'open' ? els().rightSlot : null;
  const v = activeView();
  return v ? [...v.querySelectorAll<HTMLElement>('[data-hx-panel], .bt-sheet')].find(visible) ?? null : null;
}
function regionRoot(r: RegionName): HTMLElement | null {
  const app = sh.app;
  switch (r) {
    case 'bar': return app.querySelector<HTMLElement>('.hx-bar');
    case 'list': return state.left === 'closed' ? null : state.left === 'rail' ? app.querySelector<HTMLElement>('#hx-rail .k7-rail') : app.querySelector<HTMLElement>('.hx-list.is-active');
    case 'messages': return activeView();
    case 'composer': return composerIn(activeView());
    case 'panel': return panelRoot();
    case 'dock': return state.dock === 'on' ? app.querySelector<HTMLElement>('#hx-dock') : null;
    default: return null;
  }
}
export function regionOf(node: Element | null): RegionName | null {
  const app = sh.app;
  if (!node || !app.contains(node)) return null;
  if (node.closest('.hx-bar')) return 'bar';
  if (node.closest('.hx-side')) return 'list';
  if (node.closest('#hx-dock')) return 'dock';
  if (node.closest('#hx-right-shell, [data-hx-panel], .bt-sheet')) return 'panel';
  const v = node.closest<HTMLElement>('.hx-view');
  if (v) { const c = composerIn(v); if (c && (c === node || c.contains(node) || node.closest('[data-hx-composer], .ssc, .bt-composer'))) return 'composer'; return 'messages'; }
  return null;
}
function defaultTarget(r: RegionName, root: HTMLElement): HTMLElement {
  if (r === 'bar') return els().btnSearch ?? els().btnTitle;
  if (r === 'composer') return root;
  const pref = root.querySelector<HTMLElement>('[data-hx-focus="' + r + '"]');
  if (visible(pref)) return pref;
  if (r === 'list' || r === 'dock') {
    const cur = [...root.querySelectorAll<HTMLElement>('[aria-current="true"], [aria-selected="true"]')].find(visible);
    if (cur) return cur;
  }
  if (r === 'messages') {
    const turns = [...root.querySelectorAll<HTMLElement>('[data-hx-turn]')].filter(visible);
    if (turns.length) return turns[turns.length - 1] as HTMLElement;
  }
  if (r !== 'messages') { const first = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].find(visible); if (first) return first; }
  return root;   // the region itself, made focusable
}
export function focusRegion(r: RegionName, opts?: { fresh?: boolean }): void {
  if (r === 'list' && !regionRoot('list')) setState({ left: 'open' });
  if (r === 'panel' && !regionRoot('panel')) { if (state.tab === 'session') setState({ right: 'open' }); else emit('hx:bot-settings', { open: true, from: 'keyboard' }); }
  if (r === 'dock' && state.dock !== 'on') setState({ dock: 'on' });
  const go2 = (): void => {
    const root = regionRoot(r);
    if (!root) { kit.notify(REGION_NAME[r] + ' is not available here'); return; }
    const remembered = lastInRegion[r];
    const t = (!opts || !opts.fresh) && remembered && root.contains(remembered) && visible(remembered) ? (remembered as HTMLElement) : defaultTarget(r, root);
    if (!t.matches(FOCUSABLE) && !t.hasAttribute('tabindex')) { t.setAttribute('tabindex', '-1'); t.setAttribute('data-hx-region-focus', ''); }
    t.focus({ preventScroll: false });
    if (t.scrollIntoView && r === 'messages' && t !== root) t.scrollIntoView({ block: 'nearest' });
    const sr = document.getElementById('hx-sr'); if (sr) sr.textContent = REGION_NAME[r];
    emit('hx:region', { region: r });
  };
  // panels and sidebars that just opened need a frame to render
  if (regionRoot(r)) go2(); else setTimeout(go2, 60);
}
export function cycleRegion(dir: 1 | -1): void {
  const avail = REGION_ORDER.filter((r) => regionRoot(r));
  if (!avail.length) return;
  const cur = regionOf(document.activeElement);
  let i = cur ? avail.indexOf(cur) : -1;
  i = i < 0 ? (dir > 0 ? 0 : avail.length - 1) : (i + dir + avail.length) % avail.length;
  const target = avail[i]; if (target) focusRegion(target);
}
export function rememberFocus(target: Element): void { const r = regionOf(target); if (r) lastInRegion[r] = target; }

/* ───────── things that need you (F8) ───────── */
/* Every stop from the store (registry `needsOf`), in the sidebar's order, the front tab first; each waiting part its own stop once drawn.
   F8 goes on from what is drawn now: a tab switch mid-stop leaves that stop's other parts for the next round. */
type Need = { tab: Tab; id: string };
const PART_WAIT_MS = 60, PART_TRIES = 10;   /* a stop's parts are looked for 600 ms at most once it opens, then its row or its view */
/* where F8 last landed: the stop, the part's key (core/dom.ts `waitKey`, the same across redraws), the stop's part keys in their order then;
   for this pass through the stop going this way, the parts visited, still ahead, and known; the stops' order then. Never back */
type Pass = { seen: Set<string>; ahead: Set<string>; known: Set<string> };
let lastNeed: ({ key: string; part: string | null; keys: string[]; dir: 1 | -1; order: string[]; bare: boolean } & Pass) | null = null;
/** a pass that starts at `part`: what lies after it, going `dir`, is ahead */
const passFrom = (keys: string[], part: string, dir: 1 | -1): Pass => {
  const walk = dir > 0 ? keys : [...keys].reverse();
  return { seen: new Set([part]), ahead: new Set(walk.slice(walk.indexOf(part) + 1)), known: new Set(keys) };
};
let press = 0;   /* each press makes every earlier press's wait stale */
const keyOf = (n: Need): string => n.tab + ':' + n.id;
function needs(): Need[] {
  const order: Tab[] = [state.tab, state.tab === 'session' ? 'bots' : 'session'];
  return order.flatMap((t) => (needsOf(t)?.ids() ?? []).map((id) => ({ tab: t, id })));
}
/** the stop after the last one landed on, in the direction asked: itself gone, the next of the old order still listed */
function after(list: Need[], dir: 1 | -1): number {
  if (!lastNeed) return dir > 0 ? 0 : list.length - 1;
  const now = list.map(keyOf), here = now.indexOf(lastNeed.key);
  if (here >= 0) return (here + dir + list.length) % list.length;
  const old = lastNeed.order, at = old.indexOf(lastNeed.key);
  for (let k = 1; k <= old.length; k++) { const i = now.indexOf(old[(at + dir * k + old.length * k) % old.length] ?? ''); if (i >= 0) return i; }
  return dir > 0 ? 0 : list.length - 1;
}
/** focus a stop's element; one that takes no focus of its own is given it until it loses it, or at once when it takes none */
function land(n: HTMLElement, need: Need, list: Need[], i: number, dir: 1 | -1): void {
  const lent = !n.matches(FOCUSABLE) && !n.hasAttribute('tabindex');
  if (lent) { n.setAttribute('tabindex', '-1'); n.addEventListener('blur', () => { n.removeAttribute('tabindex'); }, { once: true }); }
  n.scrollIntoView({ block: 'center', behavior: 'smooth' });
  n.focus({ preventScroll: true });
  if (lent && document.activeElement !== n) n.removeAttribute('tabindex');
  const part = waitKey(n), keys = (needsOf(need.tab)?.parts(need.id) ?? []).map(waitKey), into = keys.includes(part);
  const was = lastNeed, same = !!was?.part && was.key === keyOf(need) && was.dir === dir && into;
  /* the same pass: this part visited, and what was drawn since it began is still to visit; else a pass begins here */
  const pass: Pass = same && was ? { seen: new Set([...was.seen, part]), ahead: new Set([...was.ahead, ...keys.filter((k) => !was.known.has(k))]), known: new Set([...was.known, ...keys]) } : passFrom(keys, part, dir);
  pass.ahead.delete(part);
  lastNeed = { key: keyOf(need), part: into ? part : null, keys, dir, order: list.map(keyOf), bare: !into, ...pass };   /* bare: its row or view */
  const sr = document.getElementById('hx-sr'); if (sr) sr.textContent = (i + 1) + ' of ' + list.length + ' that need you';
}
/** the stop in hand's next part, by keys: of the parts still to visit in this pass (ahead of where it began, or drawn since), the first after
    the part's place in today's order (its key gone: after its old previous neighbour still drawn, else from the start), else the first; none: null */
function nextPart(parts: HTMLElement[], dir: 1 | -1): HTMLElement | null {
  const last = lastNeed; if (!last?.part) return null;
  if (last.dir !== dir) Object.assign(last, passFrom(last.keys, last.part, dir));   /* turning round starts a pass from the part in hand */
  const keys = parts.map(waitKey), walk = dir > 0 ? keys.map((_, k) => k) : keys.map((_, k) => keys.length - 1 - k);
  const due = (k: string): boolean => !last.seen.has(k) && (last.ahead.has(k) || !last.known.has(k));
  /* the place to go on from, as a step of `walk`: the part itself, or its old previous neighbour still drawn, or the start of the stop */
  const old = dir > 0 ? last.keys : [...last.keys].reverse(), at = old.indexOf(last.part);
  const prev = old.slice(0, Math.max(0, at)).reverse().find((k) => keys.includes(k));
  const from = keys.includes(last.part) ? walk.indexOf(keys.indexOf(last.part)) : prev != null ? walk.indexOf(keys.indexOf(prev)) : -1;
  const todo = walk.map((k, step) => ({ k, step })).filter((x) => due(keys[x.k] as string));
  const hit = todo.find((x) => x.step > from) ?? todo[0];
  return hit ? parts[hit.k] as HTMLElement : null;
}
export function nextAttention(dir: 1 | -1): void {
  const list = needs();
  if (!list.length) { kit.notify('Nothing needs you right now'); return; }
  const mine = ++press;
  const shown = needsOf(state.tab)?.shown(), drawnNow = shown ? list.findIndex((n) => n.tab === state.tab && n.id === shown) : -1;
  const here = lastNeed ? list.findIndex((n) => keyOf(n) === lastNeed?.key) : -1;
  /* within the stop in hand, while it is the one drawn: its next part not visited this pass (nextPart); none left: the next stop */
  if (lastNeed && here >= 0 && here === drawnNow) {
    const need = list[here] as Need, parts = needsOf(need.tab)?.parts(need.id) ?? [];
    /* F8 landed on its row or view as nothing was drawn yet; drawn since: its first part (its last, going back) */
    const next = lastNeed.bare ? (dir > 0 ? parts[0] : parts.at(-1)) : lastNeed.part != null ? nextPart(parts, dir) : null;
    if (next) { land(next, need, list, here, dir); return; }
  }
  /* the person opened another stop meanwhile: F8 goes on from the one drawn now, at its first part (its last, going back) */
  let i = lastNeed && drawnNow >= 0 && drawnNow !== here ? drawnNow : after(list, dir);
  /* the wait gives way to the person: another key, a pointer down or a tab switch stops it (F8 itself starts a newer wait) */
  let gone = false;
  const quit = (): void => { gone = true; removeEventListener('keydown', onKey, true); removeEventListener('pointerdown', quit, true); };
  const onKey = (e: KeyboardEvent): void => { if (e.key !== 'F8') quit(); };
  addEventListener('keydown', onKey, true); addEventListener('pointerdown', quit, true);
  const go = (tries: number): void => {
    const need = list[i] as Need, src = needsOf(need.tab);
    lastNeed = { key: keyOf(need), part: null, keys: [], dir, order: list.map(keyOf), bare: false, seen: new Set(), ahead: new Set(), known: new Set() };   /* a quick press goes past */
    if (need.tab !== state.tab) setState({ tab: need.tab });   /* the state hook mounts that tab on its first need */
    src?.open(need.id);
    let n = 0;
    const look = (): void => {
      if (gone || mine !== press || state.tab !== need.tab) { quit(); return; }
      const parts = src?.parts(need.id) ?? [];
      const part = dir > 0 ? parts[0] : parts[parts.length - 1];
      if (part) { quit(); land(part, need, list, i, dir); return; }
      if (++n < PART_TRIES) { setTimeout(look, PART_WAIT_MS); return; }
      /* nothing drawn: its row where the sidebar shows it, else its view */
      const row = src?.row(need.id), view = document.getElementById('hx-view-' + need.tab);
      const at = row && row.getClientRects().length ? row : view;
      if (at) { quit(); land(at, need, list, i, dir); return; }
      if (tries + 1 < list.length) { i = (i + dir + list.length) % list.length; go(tries + 1); return; }
      quit(); kit.notify('What needs you could not be shown');
    };
    setTimeout(look, PART_WAIT_MS);
  };
  go(0);
}

/* ───────── go to (mod+G, or g outside text fields) ───────── */
let leader: { t: number; withMod: boolean } | null = null;
const GOTO: Record<string, RegionName> = { l: 'list', m: 'messages', i: 'composer', p: 'panel', d: 'dock' };
export const leaderActive = (): boolean => !!leader;
export function startLeader(withMod: boolean): void {
  if (leader) clearTimeout(leader.t);
  const hint = $('#hx-goto', sh.app);
  hint.hidden = false;
  /* the kit's Tooltip surface (2b: its look is the kit's, shell.css only places it): "Go to", then each key and where it goes */
  hint.classList.add('k7-tip'); hint.setAttribute('data-kit', 'Tooltip');
  hint.innerHTML = '<span class="hx-goto__title">Go to</span>' + ([['L', 'list'], ['M', 'conversation'], ['I', 'composer'], ['P', 'panel'], ['D', 'dock'], ['S', 'Session'], ['B', 'Bots'], ['1-9', 'bot in the dock']] as Array<[string, string]>).concat(withMod ? [] : [['G', 'first turn']])
    .map(([k, l]) => '<span class="hx-goto__opt">' + kit.html.kbd({ keys: k }) + esc(l) + '</span>').join('');
  leader = { t: window.setTimeout(endLeader, 1600), withMod };
}
export function endLeader(): void { if (!leader) return; clearTimeout(leader.t); leader = null; const h = document.getElementById('hx-goto'); if (h) h.hidden = true; }
/** the second key of a go-to; true when it was consumed */
export function leaderKey(e: KeyboardEvent): boolean {
  if (!leader) return false;
  const code = e.code || '', k = (e.key || '').toLowerCase();
  const withMod = leader.withMod;
  endLeader();
  if (e.key === 'Escape') { e.preventDefault(); return true; }
  if (/^Digit[1-9]$/.test(code)) { e.preventDefault(); openDockBot(+code.slice(5)); return true; }
  const letter = /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : k;
  const region = GOTO[letter];
  if (region) { e.preventDefault(); focusRegion(region); return true; }
  if (letter === 's' || letter === 'b') { e.preventDefault(); setState({ tab: letter === 's' ? 'session' : 'bots' }); return true; }
  if (letter === 'g' && !withMod) { e.preventDefault(); emit('hx:nav', { action: 'first', region: regionOf(document.activeElement) ?? 'messages' }); return true; }
  return false;
}
function openDockBot(n: number): void {
  const api = getDockApi();
  const id = api ? api.botAt(n) : (data().bots.snapshot().bots[n - 1] ?? { id: null }).id;
  if (!id) { kit.notify('No bot ' + n + ' in the dock'); return; }
  setState({ tab: 'bots' }); sh.selection.bots = id;
  emit('hx:bot-select', { id, from: 'keyboard' }); updateTitle();
}
