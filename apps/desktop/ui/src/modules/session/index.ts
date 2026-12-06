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
/* F8 asks the store, mounted or not (shell/regions.ts): every session with a blank waiting, opened through the bus (which mounts the tab) */
provideNeeds('session', {
  ids: () => data().sessions.list.get().filter((x) => sessionNeedsYou(x.id)).map((x) => x.id),
  open: (id) => { emit('hx:session-select', { id, from: 'attention' }); },
  target: (id) => document.querySelector<HTMLElement>('#hx-view-session [data-kit~="AskCard"][data-blank][data-state="needs"] button')
    ?? document.querySelector<HTMLElement>('#hx-list-session [data-id="' + CSS.escape(id) + '"]')
});
register('session', { prepare, mount: (root) => { early?.(); early = null; mountView(root); } });
register('session-list', { mount: (root) => mountList(root) });
register('session-right', { mount: (root) => mountDetails(root) });

export const session = { select: selectSession, newSession, openDetails, openDiff };
