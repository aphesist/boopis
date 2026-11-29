/* the title in the command field (where you are) and the dots that say a tab needs you */
import { $$ } from '../../core/dom';
import { state } from '../../core/state';
import { TABS } from '../../core/settings';
import type { Tab } from '../../core/types';
import { data } from '../../data';
import { els, sh } from './ctx';
import { setTitle } from './chrome';
import type { TitleLead } from './chrome';

/* ───────── title: project / session, or bots / bot ───────── */
const titleOverride: Record<Tab, string | null> = { session: null, bots: null };
const leadOverride: Record<Tab, TitleLead | null> = { session: null, bots: null };
export function setTitleOverride(tab: Tab, title: string | null, lead?: TitleLead | null): void { titleOverride[tab] = title; leadOverride[tab] = lead ?? null; }
/** a lead's bots as the roster has them now: an override keeps the bot it was given, and its look may have changed since (its record
    read after the roster, a look saved): the pill wears the bot's own look, never the one it had when the view was opened */
function fresh(lead: TitleLead): TitleLead {
  if (!lead.bot && !lead.members?.length) return lead;
  const bots = data().bots.snapshot().bots, now = <T extends { id?: string | undefined }>(b: T): T => (bots.find((x) => x.id === b.id) as T | undefined) ?? b;
  return { ...lead, ...(lead.bot ? { bot: now(lead.bot) } : {}), ...(lead.members?.length ? { members: lead.members.map(now) } : {}) };
}
/** the title pill: the open session (its glyph and title), the open bot (its orb and name) or a room (its stack and name) */
export function updateTitle(): void {
  const el = els();
  if (!el || !el.btnTitle) return;
  let t: string | null = titleOverride[state.tab], lead: TitleLead = fresh(leadOverride[state.tab] ?? {});
  if (state.tab === 'session') {
    const ss = data().sessions.list.get();
    const s = ss.find((x) => x.id === sh.selection.session) ?? ss.find((x) => x.running) ?? ss[0];
    /* the open session's own title, live (owner test 1, QA: the pill stayed "New session" after the session started and got its name) */
    const open = ss.find((x) => x.id === sh.selection.session);
    t = (open && !open.draft && open.title) || t || (s ? s.title : 'Sessions');   /* nothing open: the pill names the tab (board S41) */
    const sub = leadOverride.session ? leadOverride.session.sub : s && !s.draft ? s.branch : null;
    lead = { icon: 'session', ...(sub ? { sub } : {}) };   /* the boards' session glyph in the pill's 24 circle (sessiontab.js title) */
  } else {
    const b = data().bots.snapshot().bots.find((x) => x.id === sh.selection.bots);
    t = t || (b ? b.name : 'All bots');
    if (!leadOverride.bots) lead = b ? { bot: b } : { icon: 'bots' };
  }
  // the visible words stay in the name, in order (WCAG 2.5.3, label in name); the pill opens the details
  setTitle(t, lead, t + (lead.sub ? ' ' + lead.sub : '') + ', details');
  /* the search hint's name is its visible words in their order: "Search" and the keys as they are drawn */
  if (el.btnSearch) el.btnSearch.setAttribute('aria-label', ['Search', ...[...el.btnSearch.querySelectorAll('kbd')].map((k) => k.textContent ?? '')].join(' ').trim());
}

/* ───────── attention ─────────
   One count per tab, from the module that owns the items: 'session' for the session tab, 'bots' for the bots tab.
   'cards' and 'dock' report the same items again (a card lives inside a session or a bot thread, the dock mirrors
   both), so they never add to a tab. Values seeded from the provider stand in only until the owner reports. Other
   sources add their unique ids when they send them, or their count. */
interface Count { count: number; tab: Tab; ids: readonly string[] | null }
const attention = new Map<string, Count>();
const TABNAME: Record<Tab, string> = { session: 'Sessions', bots: 'Bots' };
const OWNER: Record<Tab, string> = { session: 'session', bots: 'bots' };
const MIRRORS = new Set(['cards', 'dock']);
export function tabForSource(src: string, tab: string | undefined): Tab {
  if (tab && (TABS as readonly string[]).includes(tab)) return tab as Tab;
  const bots = data().bots.snapshot().bots.map((b) => b.id);
  if (bots.includes(src) || /^bot/.test(String(src))) return 'bots';
  return 'session';
}
export function reportAttention(source: string, count: number, tab: string | undefined, ids: readonly string[] | undefined): void {
  const n = Math.max(0, +count || 0);
  // an owner reporting zero is kept (zero is an answer), so stale seeds never come back
  if (n || source === 'session' || source === 'bots') attention.set(source, { count: n, tab: tabForSource(source, tab), ids: Array.isArray(ids) ? ids.slice() : null });
  else attention.delete(source);
  updateAttentionDots();
}
/** what waits on the user is counted on the tab it belongs to: a bot's approval on Bots, the agent's own (an approval or a blank) on Session */
const waitTab = (w: { kind: string; bot?: string | undefined }): Tab => (w.kind === 'approval' && w.bot ? 'bots' : 'session');
export function seedAttention(): void {
  /* the collapsed rail is drawn again by its own module (a tab change, a new bot, the window's size): its upright switch is new each
     time, and says at once what the open sidebar's says (it used to keep the bare name until the next change of attention) */
  const rail = document.getElementById('hx-rail');
  if (rail && typeof MutationObserver === 'function') new MutationObserver(() => { updateAttentionDots(); }).observe(rail, { childList: true });
  for (const w of data().waits.snapshot()) attention.set('seed:' + w.id, { count: 1, tab: waitTab(w), ids: null });
  /* a wait that arrives later (a live approval or blank) and one that is decided */
  data().waits.subscribe((ev) => {
    if (ev.type === 'added') attention.set('seed:' + ev.wait.id, { count: 1, tab: waitTab(ev.wait), ids: null });
    else attention.delete('seed:' + ev.id);
    updateAttentionDots();
  });
}
export function attentionFor(tab: Tab): number {
  const owner = attention.get(OWNER[tab]);
  if (owner) {
    const ids = new Set(owner.ids ?? []);
    let n = owner.ids ? ids.size : owner.count;
    for (const [src, v] of attention) {
      if (src === OWNER[tab] || MIRRORS.has(src) || src.startsWith('seed:') || v.tab !== tab) continue;
      if (v.ids) { for (const id of v.ids) if (!ids.has(id)) { ids.add(id); n++; } } else n += v.count;
    }
    return n;
  }
  let n = 0;
  for (const [src, v] of attention) if (v.tab === tab && !MIRRORS.has(src)) n += v.count;
  return n;
}
export function updateAttentionDots(): void {
  const per: Record<Tab, number> = { session: attentionFor('session'), bots: attentionFor('bots') };
  /* the open sidebar's switch and the collapsed rail's upright one say the same of each tab */
  for (const sg of [sh.seg.tabs, document.querySelector<HTMLElement>('#hx-rail [data-rail-tabs]')]) if (sg) for (const b of $$('[role="tab"]', sg)) {
    const t = (b.dataset['value'] ?? 'session') as Tab, n = per[t] || 0;
    /* no board draws a dot on the Sessions / Bots pill (S17, 12, 13): what waits on the other side is said in words (the dock's ask
       pill, a row's "Needs you"); the tab's accessible name still counts it */
    const dot = b.querySelector('.k7-seg__dot'); if (dot) dot.removeAttribute('data-show');
    b.setAttribute('aria-label', n > 0 && t !== state.tab ? TABNAME[t] + ', needs you' : TABNAME[t]);
  }
}
