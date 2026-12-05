/* boopis session tab. Registers `session` (#hx-view-session), `session-list` (#hx-list-session) and
   `session-right` (#hx-right).
   Emits: hx:attention {source:'session', count, tab}, hx:session-select {id, from:'list'}, hx:title, hx:governance.
   Provides: stop and find (the shell's mod+. and mod+F). Listens: hx:state, hx:open-panel, hx:new-session,
   hx:session-select, hx:nav. Every colour, family, radius and size is a token. */
import { register } from '../../core/registry';
import { data } from '../../data';
import { setAttention } from './state';
import { mountView, newSession, selectSession, sessionNeedsYou } from './conversation';
import { mountList } from './list';
import { mountDetails, openDetails, openDiff } from './details';

/* until the Session tab mounts (on first need, shell/stages.ts), what needs you there is read from the store as the view would: the
   open session (the first) has a blank waiting for an answer */
let early: (() => void) | null = null;
function prepare(): void {
  const first = data().sessions.list.get()[0];
  let last = -1;
  const count = (): void => { const n = first && sessionNeedsYou(first.id) ? 1 : 0; if (n !== last) { last = n; setAttention(n); } };
  early = first ? data().sessions.conversation(first.id).subscribe(count) : null;
  count();
}
register('session', { prepare, mount: (root) => { early?.(); early = null; mountView(root); } });
register('session-list', { mount: (root) => mountList(root) });
register('session-right', { mount: (root) => mountDetails(root) });

export const session = { select: selectSession, newSession, openDetails, openDiff };
