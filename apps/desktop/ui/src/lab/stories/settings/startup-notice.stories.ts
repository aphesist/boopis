import { showStartupFailure } from '../../../host/notice';
import type { ControlsLayout } from '../../../host/window';
import { emit } from '../../../core/bus';
import type { Render, State, Story } from '../../types';

const notice = (message: string, code: string, layout?: ControlsLayout, missing = false): Render => async ({ root, wait: pause }) => {
  showStartupFailure(Object.assign(new Error(message), code ? { code } : {}), { mount: root, retry: () => undefined, diagnose: () => Promise.resolve({ missing, command: missing ? 'curl -fsSL https://example.invalid/install.sh | bash' : null }) });
  if (layout) emit('hx:window-controls', { layout });
  await pause(150);
};
const NS = (tags: State['tags'], render: Render, extra: Partial<State> = {}): State => ({ tags, render, scope: '.hx-notice', ...extra });
const startup: Story = {
  id: 'settings/startup-notice', title: 'Startup notice', area: 'settings', kind: 'surface', covers: ['surface:startup-notice'],
  states: {
    'the engine did not answer': NS(['typical'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable'), { note: 'W2-04: one sentence and Retry; no code, no details' }),
    'no engine on this computer': NS(['variant'], notice('The engine was not found.', 'hx.engine.incompatible', undefined, true), { note: 'W2-04: the install command with Copy and Check again, as first run says it' }),
    'close only (a tiling desktop)': NS(['variant'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable', 'close')),
    'close, minimize, zoom (macOS)': NS(['variant'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable', 'mac')),
    'title bar, close hovered': NS(['hover'], notice('The engine did not answer within 30 seconds.', 'hx.gateway.unreachable'), { force: [{ sel: '.hx-notice [data-win="close"]', state: 'hover' }] })
  }
};

export default startup;
