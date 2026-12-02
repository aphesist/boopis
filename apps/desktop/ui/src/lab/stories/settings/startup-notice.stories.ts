/* The startup notice (host/notice.ts): when the app cannot start, a layer over the whole window with the window's own title bar. */
import { showStartupFailure } from '../../../host/notice';
import type { ControlsLayout } from '../../../host/window';
import { emit } from '../../../core/bus';
import type { Render, State, Story } from '../../types';

/* The startup notice (host/notice.ts): when the app cannot start, a layer of the same kind as first run, with the same title bar. */
const notice = (message: string, code: string, layout?: ControlsLayout, missing = false): Render => async ({ root, wait: pause }) => {
  showStartupFailure(Object.assign(new Error(message), code ? { code } : {}), { mount: root, retry: () => undefined, diagnose: () => Promise.resolve({ missing, command: missing ? 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash' : null }) });
  if (layout) emit('hx:window-controls', { layout });
  await pause(150);
};
const NS = (tags: State['tags'], render: Render, extra: Partial<State> = {}): State => ({ tags, render, scope: '.hx-notice', ...extra });
const startup: Story = {
  id: 'settings/startup-notice', title: 'Startup notice', area: 'settings', kind: 'surface', covers: ['surface:startup-notice'], mock: { url: '/v6/__index.html', note: 'the mock has no startup notice' },
  states: {
    'the engine did not answer': NS(['typical'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable'), { note: 'W2-04: one sentence and Retry; no code, no details' }),
    'no engine on this computer': NS(['variant'], notice('Hermes was not found.', 'hx.engine.incompatible', undefined, true), { note: 'W2-04: the install command with Copy and Check again, as first run says it' }),
    'close only (a tiling desktop)': NS(['variant'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable', 'close')),
    'close, minimize, zoom (macOS)': NS(['variant'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable', 'mac')),
    'title bar, close hovered': NS(['hover'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable'), { force: [{ sel: '.hx-notice [data-win="close"]', state: 'hover' }] })
  }
};

export default startup;
