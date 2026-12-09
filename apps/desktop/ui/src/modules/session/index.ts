/* boopis session tab. Registers `session` (#hx-view-session), `session-list` (#hx-list-session) and
   `session-right` (#hx-right).
   Emits: hx:attention {source:'session', count, tab}, hx:session-select {id, from:'list'}, hx:title, hx:governance.
   Provides: stop and find (the shell's mod+. and mod+F). Listens: hx:state, hx:open-panel, hx:new-session,
   hx:session-select, hx:nav. Every colour, family, radius and size is a token. */
import { emit } from '../../core/bus';
import { provideNeeds, register } from '../../core/registry';
import { data } from '../../data';
import { reportAttention } from './state';
import { keyedParts } from '../../core/dom';
import { sessionParts, sessionStops } from './needs';
import { VIEW, mountView, newSession, selectSession } from './conversation';
import { mountList } from './list';
import { mountDetails, openDetails, openDiff } from './details';

/* the badge is said from boot, mounted or not, and on each list change, so it counts before the tab is ever opened; the open session's
   own parts are drawn by the view, which reports them itself */
let reporting = false;
function report(): void { if (reporting) return; reporting = true; data().sessions.list.subscribe(reportAttention); reportAttention(); }
/* F8 asks the same list as the badge, so the two never disagree; a stop opens through the bus so the tab mounts on that need (stages.ts) */
provideNeeds('session', {
  ids: sessionStops,
  open: (id) => { emit('hx:session-select', { id, from: 'attention' }); },
  parts: (id) => (VIEW.current === id ? keyedParts(sessionParts()) : []),   /* that session's only while it is the one drawn */
  row: (id) => document.querySelector<HTMLElement>('#hx-list-session [data-id="' + CSS.escape(id) + '"]'),
  shown: () => (VIEW.root ? VIEW.current : null)
});
register('session', { prepare: report, mount: (root) => { mountView(root); report(); } });
register('session-list', { mount: (root) => mountList(root) });
register('session-right', { mount: (root) => mountDetails(root) });

export const session = { select: selectSession, newSession, openDetails, openDiff };
