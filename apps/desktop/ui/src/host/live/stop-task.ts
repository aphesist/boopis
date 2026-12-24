import { logger } from '../../core/log';
import type { ChildTask } from '../../data/types';
import type { StopState } from '../../data/worker';
import type { GatewayClient } from '../gateway';
import { isUnknownMethod } from './wire';

const log = logger('stop-task');

export function stopTask(client: GatewayClient, gw: string, child: Pick<ChildTask, 'childSession' | 'subagentId'>, mark: (stop: StopState) => void): void {
  mark('sent');
  const told = child.childSession ? client.requestRaw('plugin.boopis.worker.stop', { session_id: gw, child_session_id: child.childSession }).then((r) => { const held = (r as { stopped?: unknown } | null)?.stopped === true; if (held) mark('held'); return held; }) : Promise.resolve(false);
  const ended = client.request('subagent.interrupt', { session_id: gw, subagent_id: child.subagentId });
  void Promise.allSettled([told, ended]).then(([plugin, engine]) => {
    if (plugin.status === 'rejected') log.warn('the plugin was not told of the stop', plugin.reason);
    if (engine.status === 'rejected') log.warn('could not stop the task', engine.reason);
    const lost = plugin.status === 'rejected' && !isUnknownMethod(plugin.reason), held = plugin.status === 'fulfilled' && plugin.value;
    if (lost || (engine.status === 'rejected' && !held)) mark('missed');
  });
}
