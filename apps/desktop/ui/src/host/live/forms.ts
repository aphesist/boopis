import { logger } from '../../core/log';
import type { FormOutcome, FormSpec, FormsSource, FormStatus, PickerItem, PickerKind } from '../../data';
import { inTauri } from '../bridge';
import { ANSWER_LATER, GatewayError } from '../gateway';
import type { GatewayClient, GatewayEvent, ServerRequest } from '../gateway';
import { answerFor, fromFreeTierLimit, fromGatewayEvent, fromPluginEvent, fromServerRequest, isRequestMethod, replyFor, splitSecrets } from '../forms';
import { limitFromSurface, rememberLimit } from '../free-tier';
import type { ErrorSurface } from '../../vendor/hermes-shared/gateway-contract.generated';
import type { FormModel } from '../forms';
import type { SecretsBridge } from '../secrets';
import type { ConnectorLogin, ConnectorsBridge } from '../connectors-bridge';
import { loginFor, signinKnown } from '../logins';

const log = logger('forms');

export interface FormEntry { model: FormModel; spec: FormSpec; gwSession: string }
export interface FormHooks {
  opened(entry: FormEntry): void;
  resolved(entry: FormEntry, status: FormStatus, stopped?: boolean): void;
}
export interface FormsOptions {
  client: GatewayClient; secrets: SecretsBridge; hooks: FormHooks;
  pickFolder?: (() => Promise<string | null>) | null;
  onFreeTierChoice?: (choice: string) => Promise<void>;
  signin?: ((s: XSignin) => Promise<void>) | null;
  cancelSignin?: ((s: XSignin) => Promise<void>) | null;
}
export type { XSignin } from '../logins';
import type { XSignin } from '../logins';
export interface FormsHost {
  source: FormsSource;
  handle(ev: GatewayEvent, ctx: { gwSession: string; model: string }): boolean;
  reload(gwSession: string, model: string): Promise<void>;
  openIds(): string[];
  serverRequest(req: ServerRequest): unknown;
  restore(gwSession: string, openRequests: unknown): void;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const withdrawn = (reason: unknown): FormStatus => (reason === 'timeout' ? 'expired' : reason === 'resolved' ? 'submitted' : 'cancelled');
function words(e: unknown): string {
  const m = message(e).replace(/^hx\.[a-z_.]+:?\s*/i, '').trim();
  return m || 'The answer was not delivered.';
}

export function createFormsHost(opts: FormsOptions): FormsHost {
  const { client, secrets, hooks } = opts;
  const open = new Map<string, FormEntry>();
  const closed = new Set<string>();

  function add(model: FormModel | null, gwSession: string): void {
    if (!model || open.has(model.id) || closed.has(model.id)) return;
    const entry: FormEntry = { model, spec: model.spec, gwSession };
    open.set(model.id, entry);
    hooks.opened(entry);
  }
  function settle(id: string, status: FormStatus, stopped = false): void {
    const entry = open.get(id);
    if (!entry) return;
    open.delete(id);
    closed.add(id);
    hooks.resolved(entry, status, stopped);
  }

  function restore(gwSession: string, openRequests: unknown): void {
    if (!Array.isArray(openRequests)) return;
    for (const r of openRequests) {
      const o = (r && typeof r === 'object' ? r : {}) as { id?: unknown; method?: unknown; params?: unknown };
      if (typeof o.method !== 'string' || (typeof o.id !== 'string' && typeof o.id !== 'number')) continue;
      const params = (o.params && typeof o.params === 'object' ? o.params : {}) as Record<string, unknown>;
      add(fromServerRequest(o.method, o.id, { ...params, session_id: typeof params['session_id'] === 'string' ? params['session_id'] : gwSession }), gwSession);
    }
  }

  const source: FormsSource = {
    async submit(id: string, outcome: FormOutcome): Promise<void> {
      const entry = open.get(id);
      if (!entry) throw new Error('This form is no longer open.');
      const src = entry.model.source;
      if (src.kind === 'hermes-request') {
        const result = answerFor(entry.model, { cancelled: false, values: outcome.values, secrets: outcome.secrets });
        if (!result || !result.value) throw new Error('There is nothing to send.');
        try { await client.respond(src.requestId, result); } catch (e) { log.warn('an answer to the engine was not delivered', e instanceof Error ? e.name : 'error'); throw new Error('The answer was not delivered.'); }
        settle(id, 'submitted');
        return;
      }
      let plain: Record<string, unknown>, targets: ReturnType<typeof splitSecrets>['secrets'];
      try { ({ plain, secrets: targets } = splitSecrets(entry.model, { ...outcome.values, ...outcome.secrets })); } catch (e) { throw new Error(message(e)); }
      for (const t of targets) {
        try { await secrets.set(t.service, t.account, t.value); } catch (e) { throw new Error('The key could not be saved: ' + words(e)); }
      }
      if (entry.model.source.kind === 'free-tier') {
        try { await opts.onFreeTierChoice?.(String(plain['choice'] ?? '')); } catch (e) { throw new Error(words(e)); }
      }
      const reply = replyFor(entry.model, { cancelled: false, values: plain, provided: targets.map((t) => t.field) });
      if (reply) {
        try { await client.requestRaw(reply.method, reply.params); } catch (e) { log.warn('a form answer was not delivered', e instanceof Error ? e.name : 'error'); throw new Error(words(e)); }
      }
      settle(id, 'submitted');
    },
    async cancel(id: string, note?: string): Promise<void> {
      const entry = open.get(id);
      if (!entry) return;
      const src = entry.model.source;
      if (src.kind === 'hermes-request') {
        try { await client.respond(src.requestId, answerFor(entry.model, { cancelled: true })); } catch (e) { log.warn('a skip was not delivered to the engine', e instanceof Error ? e.name : 'error'); }
        settle(id, 'cancelled');
        return;
      }
      const reply = replyFor(entry.model, { cancelled: true, note });
      try { if (reply) await client.requestRaw(reply.method, reply.params); } catch (e) { log.warn('a form cancel was not delivered', e instanceof Error ? e.name : 'error'); }
      settle(id, 'cancelled');
    },
    async signin(id: string, field: string): Promise<void> {
      if (!opts.signin) throw new Error('Signing in from here is not available in this build yet.');
      const s = open.get(id)?.spec.schema.properties?.[field]?.['x-signin'];
      if (!s) throw new Error('This form has no sign-in to run.');
      await opts.signin(s);
    },
    cancelSignin: async (id: string, field: string): Promise<void> => {
      const s = open.get(id)?.spec.schema.properties?.[field]?.['x-signin'];
      if (s) await opts.cancelSignin?.(s);
    },
    login: (s: XSignin) => { const l = s.server || s.command !== undefined || s.args !== undefined ? null : loginFor(s.provider); return l ? { known: true, line: l.line } : { known: !!s.server }; },
    can: { signin: !!opts.signin, upload: false, folder: !!opts.pickFolder },
    pickerItems: (_kind: PickerKind): readonly PickerItem[] => [],
    pickFolder: () => (opts.pickFolder ? opts.pickFolder() : Promise.resolve(null))
  };

  return {
    source,
    handle(ev, ctx) {
      const p = (ev.payload ?? {}) as Record<string, unknown>;
      switch (ev.type) {
        case 'plugin.boopis.form.opened': add(fromPluginEvent(ctx.gwSession, p, ctx.model), ctx.gwSession); return true;
        case 'plugin.boopis.form.resolved': {
          const status = p['status'];
          settle(String(p['form_id'] ?? ''), status === 'cancelled' || status === 'expired' ? status : 'submitted', p['why'] === 'stopped');
          return true;
        }
        case 'clarify.request': add(fromGatewayEvent('clarify.request', ctx.gwSession, { ...p, ...(typeof ev['execution_generation'] === 'number' && p['execution_generation'] === undefined ? { execution_generation: ev['execution_generation'] } : {}) }, ctx.model), ctx.gwSession); return true;
        case 'message.complete': {
          const limit = limitFromSurface(p['error_surface'] as ErrorSurface | null | undefined);
          if (limit) { rememberLimit(limit); add(fromFreeTierLimit(limit, `${ctx.gwSession}:${String(ev.seq ?? Date.now())}`), ctx.gwSession); }
          return false;
        }
        case 'connection.open_requests':
          restore(ctx.gwSession, p['open_requests']);
          return true;
        case 'request.cancel': {
          const id = String(p['id'] ?? '');
          if (open.get(id)?.model.source.kind !== 'hermes-request') return false;
          settle(id, withdrawn(p['reason']));
          return true;
        }
        case 'clarify.settled': case 'clarify.cancelled': settle(String(p['prompt_id'] ?? ''), ev.type === 'clarify.cancelled' ? 'cancelled' : 'submitted'); return true;
        default: return false;
      }
    },
    async reload(gwSession, model) {
      let res: unknown;
      try { res = await client.requestRaw('plugin.boopis.form.list', { session_id: gwSession }); } catch { return; }
      const forms = (res as { forms?: unknown } | null)?.forms;
      if (Array.isArray(forms)) for (const f of forms) if (f && typeof f === 'object') add(fromPluginEvent(gwSession, f as Record<string, unknown>, model), gwSession);
    },
    openIds: () => [...open.keys()],
    serverRequest(req) {
      if (!isRequestMethod(req.method)) throw new GatewayError(-32601, 'this client does not answer ' + req.method, { code: 'hx.host.unsupported' });
      const model = fromServerRequest(req.method, req.id, req.params && typeof req.params === 'object' ? (req.params as Record<string, unknown>) : {});
      if (!model || model.source.kind !== 'hermes-request') throw new GatewayError(-32602, req.method + ' named no session to ask in', { code: 'hx.invalid_params' });
      add(model, model.source.sessionId);
      return ANSWER_LATER;
    },
    restore
  };
}

export async function tauriPickFolder(): Promise<string | null> {
  const { commands } = await import('../bindings');
  return commands.pickFolder();
}
export async function chooseAnotherModel(choice: string): Promise<void> {
  if (choice !== 'choose') return;
  const { changeModels } = await import('../change-models');
  await changeModels();
}
export const hasHostDialogs = (): boolean => inTauri();

export function loginFailure(r: ConnectorLogin): string {
  if (r.timed_out) return 'The sign-in command was stopped for running too long.';
  const last = r.output.at(-1);
  return `${r.command_line} ended with ${r.code === null ? 'no exit code' : 'exit code ' + String(r.code)}.` + (last ? ' It said: ' + last : '');
}
export async function hostSignin(s: XSignin, bridge?: ConnectorsBridge): Promise<void> {
  if (!signinKnown(s)) throw new Error('This sign-in is not one boopis knows.');
  const b = bridge ?? (await import('../connectors-bridge')).tauriConnectorsBridge();
  if (s.server) { await b.signin(s.server); return; }
  const r = await b.login(s.provider ?? '');
  if (!r.ok) throw new Error(loginFailure(r));
}
export async function hostCancelSignin(s: XSignin, bridge?: ConnectorsBridge): Promise<void> {
  if (!s.server) return;
  const b = bridge ?? (await import('../connectors-bridge')).tauriConnectorsBridge();
  await b.cancelSignin(s.server);
}
