/* boopis session tab. Registers `session` (#hx-view-session), `session-list` (#hx-list-session) and
   `session-right` (#hx-right).
   Emits: hx:attention {source:'session', count, tab}, hx:session-select {id, from:'list'}, hx:title, hx:governance.
   Provides: stop and find (the shell's mod+. and mod+F). Listens: hx:state, hx:open-panel, hx:new-session,
   hx:session-select, hx:nav. Every colour, family, radius and size is a token. */
import { emit } from '../../core/bus';
import { provideNeeds, register } from '../../core/registry';
import { data } from '../../data';
import { setAttention } from './state';
import { mountView, newSession, selectSession, sessionNeedsYou } from './conversation';
import { sectionOf } from './sections';
import { mountList } from './list';
import { mountDetails, openDetails, openDiff } from './details';

/* until the Session tab mounts (on first need, shell/stages.ts), what needs you there is read from the store as the view would count it:
   the session it would open (the list's first, followed as the list changes) has a blank waiting for an answer */
let early: (() => void) | null = null;
function prepare(): void {
  let last = -1, watching: string | null = null, offConv: (() => void) | null = null;
  const count = (): void => {
    const first = data().sessions.list.get()[0]?.id ?? null;
    if (first !== watching) { offConv?.(); watching = first; offConv = first ? data().sessions.conversation(first).subscribe(count) : null; }
    const n = first && sessionNeedsYou(first) ? 1 : 0;
    if (n !== last) { last = n; setAttention(n); }
  };
  const offList = data().sessions.list.subscribe(count);
  early = (): void => { offList(); offConv?.(); };
  count();
}
/* F8 asks the store, mounted or not (shell/regions.ts): the sessions that wait on you, the sidebar's Needs you first in its order, then the
   rest in the list's order; one is opened through the bus (which mounts the tab), then its first waiting part takes the focus */
/* F8 asks the store, mounted or not (shell/regions.ts): the sessions in the sidebar's Needs you (the list's own flag, so a key press never
   loads a conversation), in its order; one is opened through the bus, then its waiting part (an approval, a change, a blank, a form) */
const WAITING = ['[data-kit~="AskCard"][data-state="needs"] [data-hold]', '[data-kit~="AskCard"][data-state="needs"] button', 'hx-card [data-hx-attention]']
  .map((x) => '#hx-view-session ' + x).join(', ');
export const sessionNeeds = (): string[] => data().sessions.list.get().filter((x) => !x.draft && sectionOf(x) === 'needs').map((x) => x.id);
provideNeeds('session', {
  ids: sessionNeeds,
  open: (id) => { emit('hx:session-select', { id, from: 'attention' }); },
  target: (id) => {
    const row = document.querySelector<HTMLElement>('#hx-list-session [data-id="' + CSS.escape(id) + '"]');
    return document.querySelector<HTMLElement>(WAITING) ?? (row?.getClientRects().length ? row : document.getElementById('hx-view-session'));
  }
});
register('session', { prepare, mount: (root) => { early?.(); early = null; mountView(root); } });
register('session-list', { mount: (root) => mountList(root) });
register('session-right', { mount: (root) => mountDetails(root) });

export const session = { select: selectSession, newSession, openDetails, openDiff };
