import { emit } from '../../core/bus';
import { provideNeeds, register } from '../../core/registry';
import { data } from '../../data';
import { reportAttention } from './state';
import { keyedParts } from '../../core/dom';
import { sessionParts, sessionStops } from './needs';
import { VIEW, mountView, newSession, selectSession } from './conversation';
import { mountList } from './list';
import { mountDetails, openDetails, openDiff } from './details';

let reporting = false;
function report(): void { if (reporting) return; reporting = true; data().sessions.list.subscribe(reportAttention); reportAttention(); }
provideNeeds('session', {
  ids: sessionStops,
  open: (id) => { emit('hx:session-select', { id, from: 'attention' }); },
  parts: (id) => (VIEW.current === id ? keyedParts(sessionParts()) : []),
  row: (id) => document.querySelector<HTMLElement>('#hx-list-session [data-id="' + CSS.escape(id) + '"]'),
  shown: () => (VIEW.root ? VIEW.current : null)
});
register('session', { prepare: report, mount: (root) => { mountView(root); report(); } });
register('session-list', { mount: (root) => mountList(root) });
register('session-right', { mount: (root) => mountDetails(root) });

export const session = { select: selectSession, newSession, openDetails, openDiff };
