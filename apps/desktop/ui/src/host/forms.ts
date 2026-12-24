import { asReview } from './connector-review';
import { aboutOf } from './live/form-about';
import { unlessEngine } from './errors';
import { endpointSchema } from '../data/providers';
import type { EndpointValues } from '../data/providers';
import type { FieldSchema, FormKind, FormSchema, FormSpec, Origin } from '../data/types';
import type { LimitView } from './free-tier';
import { limitTitle, resetText } from './free-tier';

export interface FormField {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean';
  title: string;
  description: string;
  required: boolean;
  options: readonly string[] | null;
  optionNames: readonly string[];
  multi: boolean;
  other: boolean;
  secret: boolean;
  secretRef: string | null;
  default: unknown;
}

export interface DiffLine { key: string; from: unknown; to: unknown }

export type FormSource =
  | { kind: 'host' }
  | { kind: 'plugin'; sessionId: string }
  | { kind: 'free-tier' }
  | { kind: 'hermes'; sessionId: string; method: 'approval.respond' | 'clarify.respond'; promptId: string; generation: number; multi: boolean }
  | { kind: 'hermes-request'; sessionId: string; requestId: string; method: RequestMethod };

export interface FormModel {
  id: string;
  kind: string;
  title: string;
  body: string;
  fields: readonly FormField[];
  submitLabel: string;
  cancelLabel: string;
  hold: boolean;
  sensitive: boolean;
  origin: string;
  diff: readonly DiffLine[];
  source: FormSource;
  spec: FormSpec;
}

const KINDS: ReadonlySet<string> = new Set<FormKind>(['credential', 'question', 'approval', 'permission', 'signin', 'setup', 'connector', 'choice', 'plan', 'feedback', 'endpoint']);
const kindOf = (k: unknown): FormKind => (typeof k === 'string' && KINDS.has(k) ? (k as FormKind) : 'question');
export function originFor(origin: string, model: string): Origin {
  if (origin === 'agent') return { kind: 'agent', model };
  if (origin === 'plugin' || origin === 'hermes' || origin === 'host') return { kind: origin };
  if (origin === 'mcp') return { kind: 'mcp' };
  return { kind: 'teammate', ids: [] };
}
const timeOf = (v: unknown): number | undefined => { const n = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : undefined; };
const inOrder = (props: unknown): Array<[string, unknown]> => { const at = (f: unknown): number => Number(obj(f)['x-order'] ?? 0); return Object.entries(obj(props)).sort((a, b) => at(a[1]) - at(b[1])); }, schemaOf = (v: unknown): FormSchema => { const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>; return { properties: Object.fromEntries(inOrder(o['properties'])) as Record<string, FieldSchema>, required: Array.isArray(o['required']) ? o['required'].filter((x): x is string => typeof x === 'string') : [] }; };
interface SpecIn { id: string; kind: unknown; title: string; body: string; schema: unknown; submit: unknown; cancel: unknown; origin: Origin; expiresAt?: number | undefined; defer?: boolean }
function buildSpec(i: SpecIn): FormSpec {
  const submit = obj(i.submit), cancel = i.cancel === false ? false : obj(i.cancel);
  return {
    id: i.id, kind: kindOf(i.kind), title: i.title, schema: schemaOf(i.schema), origin: i.origin,
    ...(i.body ? { why: i.body } : {}),
    submit: { ...(typeof submit['label'] === 'string' ? { label: submit['label'] } : {}), ...(submit['hold'] === true ? { hold: true } : {}) },
    ...(cancel === false ? { cancel: false as const } : typeof cancel['label'] === 'string' ? { cancel: { label: cancel['label'] } } : {}),
    ...(i.expiresAt !== undefined ? { expiresAt: i.expiresAt } : {}),
    ...(i.defer === false ? { defer: false } : {})
  };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function fieldsOf(schema: unknown): FormField[] {
  const s = obj(schema);
  const required = new Set(strings(s['required']));
  const out: FormField[] = [];
  for (const [name, raw] of inOrder(s['properties'])) {
    const f = obj(raw);
    const type = f['type'];
    if (type !== 'string' && type !== 'number' && type !== 'integer' && type !== 'boolean') continue;
    const options = Array.isArray(f['enum']) ? f['enum'].map(String) : null;
    out.push({
      name, type, title: str(f['title'], name), description: str(f['description']), required: required.has(name),
      options, optionNames: strings(f['enumNames']), multi: f['x-multi'] === true, other: f['x-other'] === true,
      secret: f['x-secret'] === true, secretRef: typeof f['x-secret-ref'] === 'string' ? f['x-secret-ref'] : null, default: f['default']
    });
  }
  return out;
}

const label = (j: unknown, d: string): string => str(obj(j)['label'], d);

export function fromHostForm(f: { form_id: string; kind: string; title: string; body: string; schema: unknown; submit: unknown; cancel: unknown; sensitive: boolean; origin: string; diff: readonly { key: string; from?: unknown; to: unknown }[] }): FormModel {
  return {
    id: f.form_id, kind: f.kind, title: f.title, body: f.body, fields: fieldsOf(f.schema), submitLabel: label(f.submit, 'Continue'),
    cancelLabel: label(f.cancel, 'Not now'), hold: obj(f.submit)['hold'] === true, sensitive: f.sensitive, origin: f.origin,
    diff: f.diff.map((d) => ({ key: d.key, from: d.from ?? null, to: d.to })), source: { kind: 'host' },
    spec: { ...buildSpec({ id: f.form_id, kind: f.kind, title: f.title, body: f.body, schema: f.schema, submit: f.submit, cancel: f.cancel, origin: { kind: 'host' }, defer: false }), ...(f.diff.length ? { diff: hostDiff(f.diff) } : {}) }
  };
}

function hostDiff(diff: readonly { key: string; from?: unknown; to: unknown }[]): string {
  return diff.flatMap((d) => [...(d.from == null ? [] : ['-' + d.key + ': ' + JSON.stringify(d.from)]), '+' + d.key + ': ' + JSON.stringify(d.to)]).join('\n');
}

export function fromPluginEvent(sessionId: string, p: Obj, model = ''): FormModel | null {
  const id = str(p['form_id']);
  if (!id) return null;
  const raw = p['origin'], mod = obj(raw)['kind'] === 'mod' && str(obj(raw)['plugin']) ? { kind: 'mod' as const, plugin: str(obj(raw)['plugin']) } : null;
  const origin = typeof raw === 'string' ? raw : mod ? 'mod' : 'agent';
  return {
    id, kind: str(p['kind'], 'question'), title: str(p['title'], 'boopis needs something'), body: str(p['body']), fields: fieldsOf(p['schema']),
    submitLabel: label(p['submit'], 'Send'), cancelLabel: label(p['cancel'], 'Cancel'), hold: obj(p['submit'])['hold'] === true,
    sensitive: p['sensitive'] === true, origin, diff: [], source: { kind: 'plugin', sessionId },
    spec: { ...buildSpec({ id, kind: p['kind'], title: str(p['title'], 'boopis needs something'), body: str(p['body']), schema: p['schema'], submit: p['submit'], cancel: p['cancel'], origin: mod ?? originFor(origin, model), expiresAt: timeOf(p['expires_at']) }), ...aboutOf(p['about']) }
  };
}

const CHOICE_NAMES: Readonly<Record<string, string>> = { once: 'Allow once', session: 'Allow for this session', always: 'Always allow', deny: 'Deny' };

export function fromGatewayEvent(type: string, sessionId: string, p: Obj, model = ''): FormModel | null {
  const promptId = str(p['prompt_id']);
  const generation = typeof p['execution_generation'] === 'number' ? p['execution_generation'] : null;
  if (!promptId || generation === null) return null;
  if (type === 'approval.request') {
    const choices = strings(p['choices']);
    const field: FormField = {
      name: 'choice', type: 'string', title: 'Decision', description: '', required: true, options: choices, optionNames: choices.map((c) => CHOICE_NAMES[c] ?? c),
      multi: false, other: false, secret: false, secretRef: null, default: choices.includes('once') ? 'once' : choices[0]
    };
    const command = str(p['command']);
    return {
      id: promptId, kind: 'approval', title: 'Allow this command?', body: [str(p['description']), command].filter(Boolean).join('\n'), fields: [field],
      submitLabel: 'Decide', cancelLabel: 'Deny', hold: false, sensitive: false, origin: 'hermes', diff: [],
      source: { kind: 'hermes', sessionId, method: 'approval.respond', promptId, generation, multi: false },
      spec: buildSpec({ id: promptId, kind: 'permission', title: 'Allow this command?', body: [str(p['description']), command].filter(Boolean).join('\n'), origin: { kind: 'hermes' },
        schema: { properties: { choice: { type: 'string', title: 'Decision', enum: choices, enumNames: choices.map((c) => CHOICE_NAMES[c] ?? c), default: choices.includes('once') ? 'once' : choices[0] } }, required: ['choice'] }, submit: { label: 'Decide' }, cancel: { label: 'Deny' } })
    };
  }
  if (type === 'clarify.request') {
    const choices = strings(p['choices']);
    const multi = p['multi_select'] === true;
    const field: FormField = {
      name: 'answer', type: 'string', title: 'Answer', description: '', required: false, options: choices.length ? choices : null, optionNames: [],
      multi, other: choices.length > 0, secret: false, secretRef: null, default: undefined
    };
    return {
      id: promptId, kind: 'question', title: str(p['question'], 'A question for you'), body: '', fields: [field], submitLabel: 'Answer', cancelLabel: 'Skip',
      hold: false, sensitive: false, origin: 'hermes', diff: [],
      source: { kind: 'hermes', sessionId, method: 'clarify.respond', promptId, generation, multi },
      spec: buildSpec({ id: promptId, kind: 'question', title: str(p['question'], 'A question for you'), body: '', origin: originFor(model ? 'agent' : 'hermes', model),
        schema: { properties: { answer: { type: 'string', title: 'Answer', ...(choices.length ? { enum: choices, 'x-other': true, ...(multi ? { 'x-multi': true } : {}) } : {}) } }, required: [] }, submit: { label: 'Answer' }, cancel: { label: 'Skip' } })
    };
  }
  return null;
}

export const LIMIT_CHOICES = ['choose', 'wait'] as const;

export function fromFreeTierLimit(limit: LimitView, key: string, now = Date.now()): FormModel {
  const id = 'free-tier-limit:' + key;
  const title = limitTitle(limit.code);
  const body = [limit.message, resetText(limit.resetsAtMs, now)].filter(Boolean).join('\n');
  const names = ['Choose another model', limit.resetsAtMs ? 'Wait until it lifts' : 'Wait and try again'];
  const field: FormField = { name: 'choice', type: 'string', title: 'What next', description: '', required: true, options: LIMIT_CHOICES, optionNames: names, multi: false, other: false, secret: false, secretRef: null, default: 'choose' };
  return {
    id, kind: 'choice', title, body, fields: [field], submitLabel: 'Continue', cancelLabel: 'Dismiss', hold: false, sensitive: false, origin: 'hermes', diff: [],
    source: { kind: 'free-tier' },
    spec: buildSpec({ id, kind: 'choice', title, body, origin: { kind: 'hermes' }, schema: { properties: { choice: { type: 'string', title: 'What next', enum: [...LIMIT_CHOICES], enumNames: names, default: 'choose' } }, required: ['choice'] }, submit: { label: 'Continue' }, cancel: { label: 'Dismiss' } })
  };
}

export interface Reply { method: string; params: Obj }

export function replyFor(form: FormModel, outcome: { cancelled: true; note?: string | undefined } | { cancelled: false; values: Obj; provided?: readonly string[] }): Reply | null {
  const src = form.source;
  if (src.kind === 'host' || src.kind === 'free-tier' || src.kind === 'hermes-request') return null;
  if (src.kind === 'plugin') {
    if (outcome.cancelled) return { method: 'plugin.boopis.form.cancel', params: { session_id: src.sessionId, form_id: form.id, ...(outcome.note ? { note: outcome.note } : {}) } };
    return { method: 'plugin.boopis.form.submit', params: { session_id: src.sessionId, form_id: form.id, values: outcome.values, provided: [...(outcome.provided ?? [])] } };
  }
  const base = { session_id: src.sessionId, execution_generation: src.generation, prompt_id: src.promptId };
  if (src.method === 'approval.respond') {
    const choice = outcome.cancelled ? 'deny' : str(outcome.values['choice'], 'deny');
    return { method: src.method, params: { ...base, choice } };
  }
  const raw = outcome.cancelled ? '' : outcome.values['answer'];
  const answer = Array.isArray(raw) ? raw.map(String).join(', ') : typeof raw === 'string' ? raw : '';
  return { method: src.method, params: { ...base, answer } };
}

export interface SecretTarget { field: string; service: string; account: string; value: string }

export function splitSecrets(form: FormModel, values: Obj): { plain: Obj; secrets: SecretTarget[] } {
  const plain: Obj = {};
  const secrets: SecretTarget[] = [];
  const secretFields = new Map(form.fields.filter((f) => f.secret).map((f) => [f.name, f]));
  for (const [name, value] of Object.entries(values)) {
    const field = secretFields.get(name);
    if (!field) { plain[name] = value; continue; }
    if (typeof value !== 'string' || value === '') continue;
    const m = /^secret:\/\/([a-z0-9][a-z0-9_.-]*)\/([a-z0-9][a-z0-9_.-]*)$/.exec(field.secretRef ?? '');
    if (!m) throw new Error('The secret field ' + name + ' names no place to store it');
    secrets.push({ field: name, service: 'boopis.' + (m[1] ?? ''), account: m[2] ?? '', value });
  }
  return { plain, secrets };
}

export const REQUEST_METHODS = ['secret', 'sudo', 'vault.unlock_prompt', 'vault.save_login', 'vault.code'] as const;
export type RequestMethod = (typeof REQUEST_METHODS)[number];
export const isRequestMethod = (m: string): m is RequestMethod => (REQUEST_METHODS as readonly string[]).includes(m);

interface RequestCopy { title: string; why: string; effect: string; schema: FormSchema; submit: string; cancel: string }
const chip = (s: string): string => (s.includes('`') ? s : '`' + s + '`');
const secretField = (title: string): FieldSchema => ({ type: 'string', title, 'x-secret': true });
const sentence = (...parts: string[]): string => parts.map((x) => x.trim()).filter(Boolean).map((x) => (/[.!?]$/.test(x) ? x : x + '.')).join(' ');

function copyFor(method: RequestMethod, p: Obj): RequestCopy {
  switch (method) {
    case 'secret': {
      const env = str(p['env_var']), meta = obj(p['metadata']), skill = str(meta['skill_name']), needed = str(meta['required_for']);
      return {
        title: 'boopis needs ' + (env || 'a credential'),
        why: sentence(unlessEngine('hx.engine.refused', str(p['prompt'])) || 'boopis needs a value to continue.', skill ? 'It is for the ' + chip(skill) + ' skill.' : '', needed ? 'Needed for ' + needed + '.' : '', str(meta['help'])),
        effect: 'Saved in this bot’s own `.env` file, never shown to the model.',
        schema: { properties: { value: secretField(env || 'Value') }, required: ['value'] }, submit: 'Send it', cancel: 'Skip'
      };
    }
    case 'sudo': {
      const command = str(p['command']).trim();
      return {
        title: 'boopis needs your sudo password',
        why: command ? 'It wants to run ' + chip(command) + ' as an administrator.' : 'Check the command in the conversation first.',
        effect: 'Kept for this session only, outside the conversation.',
        schema: { properties: { password: secretField('sudo password') }, required: ['password'] }, submit: 'Send it', cancel: 'Cancel'
      };
    }
    case 'vault.unlock_prompt': {
      const name = str(p['display_name']) || str(p['backend']) || 'the password manager';
      return {
        title: 'Unlock ' + name,
        why: 'boopis wants a login saved in ' + name + ' for this session.',
        effect: 'Goes straight to ' + name + ', never to the model.',
        schema: { properties: { password: secretField('Master password') }, required: ['password'] }, submit: 'Unlock', cancel: 'Keep locked'
      };
    }
    case 'vault.save_login': {
      const origin = str(p['origin']), site = str(p['site']) || origin;
      return {
        title: 'Save your ' + (site || 'site') + ' login?',
        why: origin ? 'boopis has no login for the sign-in page at ' + origin + '.' : 'boopis has no login for this sign-in page.',
        effect: 'Kept in boopis’s vault, and never shown to the model.',
        schema: { properties: { identifier: { type: 'string', title: 'Email or username', placeholder: 'you@example.com' }, password: secretField('Password') }, required: ['identifier', 'password'] },
        submit: 'Save and sign in', cancel: 'Don’t save'
      };
    }
    case 'vault.code': {
      const site = str(p['site']);
      return {
        title: 'Verification code' + (site ? ' for ' + site : ''),
        why: sentence(site ? site + ' is asking for a one-time code.' : 'A site is asking for a one-time code.', str(p['hint'])),
        effect: 'Typed into the page, never shown to the model.',
        schema: { properties: { code: secretField('Code') }, required: ['code'] }, submit: 'Enter code', cancel: 'Skip'
      };
    }
  }
}

export function fromServerRequest(method: string, id: string | number, p: Obj): FormModel | null {
  if (!isRequestMethod(method)) return null;
  const requestId = String(id), sessionId = str(p['session_id']);
  if (!requestId || !sessionId) return null;
  const c = copyFor(method, p);
  return {
    id: requestId, kind: 'credential', title: c.title, body: c.why, fields: fieldsOf(c.schema), submitLabel: c.submit, cancelLabel: c.cancel,
    hold: false, sensitive: true, origin: 'hermes', diff: [], source: { kind: 'hermes-request', sessionId, requestId, method },
    spec: { ...buildSpec({ id: requestId, kind: 'credential', title: c.title, body: c.why, schema: c.schema, submit: { label: c.submit }, cancel: { label: c.cancel }, origin: { kind: 'hermes' } }), effect: c.effect, receipt: 'Sent', busyText: 'Sending' }
  };
}

export function answerFor(form: FormModel, outcome: { cancelled: true } | { cancelled: false; values: Obj; secrets: Readonly<Record<string, string>> }): { value: string } | null {
  const src = form.source;
  if (src.kind !== 'hermes-request') return null;
  if (outcome.cancelled) return { value: '' };
  const secret = (name: string): string => outcome.secrets[name] ?? '';
  switch (src.method) {
    case 'secret': return { value: secret('value') };
    case 'sudo': case 'vault.unlock_prompt': return { value: secret('password') };
    case 'vault.save_login': {
      const identifier = str(outcome.values['identifier']).trim(), password = secret('password');
      return { value: identifier && password ? JSON.stringify({ identifier, password }) : '' };
    }
    case 'vault.code': return { value: secret('code').replace(/[\s-]/g, '') };
  }
}

type HostFormIn = Parameters<typeof fromHostForm>[0];
export interface ConnectorFormIn extends HostFormIn { contents?: ReadonlyArray<readonly [string, string]>; pinned?: string | null; effect?: string | null }

export function fromConnectorForm(f: ConnectorFormIn): FormModel {
  const base = fromHostForm(f);
  const hold = obj(f.submit)['hold'] === true;
  const spec: FormSpec = {
    ...base.spec,
    submit: { ...(base.spec.submit ?? {}), hold },
    ...(f.effect ? { effect: f.effect } : {})
  };
  return { ...base, hold, spec: hold ? asReview(spec, f.contents ?? [], f.pinned) : { ...spec, ...(f.contents?.length ? { contents: f.contents } : {}), ...(f.pinned ? { pinned: f.pinned } : {}) } };
}

export function connectorSigninForm(server: string, provider: string, host: string): FormModel {
  const id = 'connector.signin.' + server;
  const title = 'Sign in to ' + provider;
  const body = 'boopis signs in for you: it opens ' + host + ' in your browser and keeps the tokens in its own store, where nobody reads them.';
  const schema = { properties: { signin: { 'x-signin': { provider, flow: 'browser', host, server } } }, required: ['signin'] };
  const spec = buildSpec({ id, kind: 'signin', title, body, schema, submit: { label: 'Sign in' }, cancel: { label: 'Not now' }, origin: { kind: 'host' }, defer: false });
  return { id, kind: 'signin', title, body, fields: [], submitLabel: 'Sign in', cancelLabel: 'Not now', hold: false, sensitive: false, origin: 'host', diff: [], source: { kind: 'host' }, spec: { ...spec, provider } };
}

const ENDPOINT_WORDS: Readonly<Record<string, { title?: string; hint?: string; placeholder?: string }>> = {
  api_mode: { title: 'API' },
  key: { hint: 'Kept on this computer.' },
  extra_models: { placeholder: 'One per line' }
};
function endpointWords(name: string, f: FieldSchema): FieldSchema {
  const { description: _d, ...rest } = f;
  const w = ENDPOINT_WORDS[name] ?? {};
  return { ...rest, ...(w.title ? { title: w.title } : {}), ...(w.hint ? { description: w.hint } : {}), ...(w.placeholder ? { placeholder: w.placeholder } : {}) };
}

export function endpointForm(step: 'test' | 'save', o: { found?: readonly string[]; values?: Partial<EndpointValues> } = {}): FormModel {
  const id = 'endpoint.' + step;
  const title = step === 'test' ? 'Add an endpoint of your own' : 'Choose its models';
  const body = step === 'test' ? 'Test lists its models and saves nothing.' : o.found?.length ? '' : 'Add the model ids it serves.';
  const full = endpointSchema(step === 'save' ? o.found ?? [] : undefined);
  const hide = step === 'test' ? ['extra_models', 'picks'] : ['key'];
  const properties: Record<string, FieldSchema> = {};
  for (const [name, f] of Object.entries(full.properties ?? {})) {
    if (hide.includes(name)) continue;
    const v = (o.values as Record<string, unknown> | undefined)?.[name];
    const g = endpointWords(name, f);
    properties[name] = v !== undefined && name !== 'picks' ? { ...g, default: v } : g;
  }
  const schema = { type: 'object' as const, properties, required: (full.required ?? []).filter((n) => !hide.includes(n)) };
  const receipt = step === 'test' ? 'Tested, and what it found is next.' : 'Saved to your model list.';
  const submit = { label: step === 'test' ? 'Test' : 'Save endpoint' };
  const cancel = { label: 'Cancel' };
  const spec = buildSpec({ id, kind: 'endpoint', title, body, schema, submit, cancel, origin: { kind: 'host' }, defer: false });
  return { id, kind: 'endpoint', title, body, fields: fieldsOf(schema), submitLabel: submit.label, cancelLabel: cancel.label, hold: false, sensitive: step === 'test', origin: 'host', diff: [], source: { kind: 'host' }, spec: { ...spec, receipt, ...(step === 'test' ? { busyText: 'Asking the server' } : { busyText: 'Saving' }) } };
}
