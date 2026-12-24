import { CAREFUL, CAREFUL_STEPS, YES, no } from '../../data/session-s0';
import type { Avail, CarefulStep, SessionCapabilities } from '../../data/session-s0';

export const EFFORTS: readonly string[] = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export interface PluginDescribe {
  version?: string | undefined;
  capabilities?: readonly string[] | undefined;
  hx?: { ok?: boolean; why?: string } | null | undefined;
  approvals?: { mode?: string | null } | null | undefined;
}
export interface FolderDescribe {
  folder?: { cwd?: string; gate?: { command?: boolean; trusted?: boolean }; error?: string } | undefined;
  sandbox?: { ok?: boolean; why?: string } | undefined;
}
export interface SessionDescribe {
  careful?: string | null; surface?: string; running?: boolean; rewind?: { ok?: boolean; why?: string } | null; mode?: string;
}
export interface CapsInput {
  runtime: { capabilities?: readonly string[]; session_create?: { parameters?: readonly string[] } } | null;
  unavailable: Readonly<Record<string, string>>;
  plugin: PluginDescribe | null;
  folder: FolderDescribe | null;
  session: SessionDescribe | null;
  frontier: { available: boolean; why: string } | null;
  launchFolder: string | null;
  started: boolean;
  running: boolean;
}

const NO_PLUGIN = 'Sessions can’t be governed or recorded until boopis’s plugin loads.';
const OLD_ENGINE = 'This version of boopis\'s engine cannot start a session in a folder with boopis\'s tools.';
const ASKS_OFF = 'boopis can’t ask you while the engine’s approvals are off.';
const ASKS_UNKNOWN = 'Whether boopis\'s engine asks you before acting could not be read.';
export const READS_ONLY = 'Files can\'t change in this project until it has a gate command.';
const READS_UNTRUSTED = 'Files can\'t change in this project until you trust its gate.';
const READS_UNRUN = 'Files can\'t change here while this project\'s gate cannot run.';
const NEEDS_GATE = new Set<CarefulStep>(['auto_edits', 'auto']);

function gateWhy(i: CapsInput): string | null {
  if (!i.launchFolder && !i.started) return 'Choose a folder first.';
  const f = i.folder;
  if (!f?.folder) return 'This project\'s gate could not be read.';
  if (f.folder.error) return 'The folder could not be read: ' + f.folder.error + '.';
  if (!f.folder.gate?.command) return 'Needs a gate command in this project.';
  if (!f.folder.gate.trusted) return 'Needs you to trust this project\'s gate.';
  if (f.sandbox && f.sandbox.ok === false) return 'The gate cannot run here: ' + (f.sandbox.why ?? 'no sandbox') + '.';
  return null;
}

function stepAvail(step: CarefulStep, i: CapsInput, base: Avail): Avail {
  if (!base.ok) return base;
  const p = i.plugin as PluginDescribe;
  if (step === 'full') {
    if (p.hx?.ok === false) return no(p.hx.why ? cap(p.hx.why) + '.' : 'Nothing can be shipped here.');
    if (!p.hx) return no('Whether changes can be shipped here could not be read.');
    return YES;
  }
  if (i.frontier && !i.frontier.available) return no(i.frontier.why);
  const mode = p.approvals?.mode;
  if (mode === 'off') return no(ASKS_OFF);
  if (mode == null) return no(ASKS_UNKNOWN);
  const why = gateWhy(i);
  if (NEEDS_GATE.has(step)) return why ? no(why) : YES;
  const f = i.folder?.folder;
  return why && f?.gate && !f.error ? { ok: true, limit: !f.gate.command ? READS_ONLY : !f.gate.trusted ? READS_UNTRUSTED : READS_UNRUN } : YES;
}
const cap = (s: string): string => s.slice(0, 1).toUpperCase() + s.slice(1);

export function capabilitiesFrom(i: CapsInput): SessionCapabilities {
  const caps = new Set(i.runtime?.capabilities ?? []);
  const params = new Set(i.runtime?.session_create?.parameters ?? []);
  const rpc = new Set(i.plugin?.capabilities ?? []);
  const present = i.plugin != null;
  const create: Avail = !present ? no(NO_PLUGIN) : !params.has('cwd') || !params.has('toolsets') ? no(OLD_ENGINE) : YES;
  const param = (name: string, what: string): Avail => (!create.ok ? create : params.has(name) ? YES : no('This version of boopis\'s engine cannot set ' + what + ' when a session starts.'));
  const careful = Object.fromEntries(CAREFUL_STEPS.map((s) => [s, stepAvail(s, i, create)])) as Record<CarefulStep, Avail>;
  const started = i.started;
  const notYet = no('The session has not started yet.');
  const has = (m: string): boolean => rpc.has(m);
  const now = i.session?.careful as CarefulStep | null | undefined;
  const changeCareful = Object.fromEntries(CAREFUL_STEPS.map((s) => {
    if (!started) return [s, careful[s]];
    if (!present) return [s, no(NO_PLUGIN)];
    const governedNow = now != null ? now !== 'full' : i.session?.mode === 'governed';
    const inPlace = governedNow === (s !== 'full');
    if (inPlace && !has('careful.set')) return [s, no('This version of boopis cannot change that while a session runs.')];
    if (!inPlace && !(has('continue.arm') && create.ok)) return [s, no('This version of boopis cannot continue a session with new settings.')];
    const a = stepAvail(s, i, YES);
    return [s, a.ok ? { ...a, inPlace } : a];
  })) as Record<CarefulStep, Avail & { inPlace?: boolean }>;
  const rewind: Avail = !started ? notYet : !present ? no(NO_PLUGIN) : !has('checkpoint.rewind') ? no('This version of boopis cannot rewind files.')
    : i.session?.rewind?.ok === true ? (i.running ? no('Rewind when this turn has finished.') : YES)
    : no(i.session?.rewind?.why ? cap(i.session.rewind.why) + (i.session.rewind.why.endsWith('.') ? '' : '.') : 'Whether files can be rewound here could not be read.');
  const continued: Avail = !started ? notYet : has('continue.arm') && create.ok ? YES : no('This version of boopis cannot continue a session with new settings.');
  return {
    engine: { caps, createParams: params },
    plugin: { present, version: i.plugin?.version ?? null, rpc },
    launch: {
      create,
      folder: create.ok ? YES : create,
      model: param('model', 'the model'),
      effort: param('reasoning', 'the effort'),
      skills: param('skills', 'skills'),
      efforts: params.has('reasoning') ? EFFORTS : [],
      careful
    },
    session: {
      fork: !started ? notYet : i.unavailable['sessions.fork'] ? no(i.unavailable['sessions.fork']) : YES,
      compact: !started ? notYet : i.unavailable['sessions.compact'] ? no(i.unavailable['sessions.compact']) : YES,
      rewind,
      changeModel: started ? YES : notYet,
      changeEffort: !started ? notYet : caps.size || params.size ? YES : no('This version of boopis\'s engine cannot change the effort while a session runs.'),
      changeCareful, changeFolder: continued, changeSkills: continued
    }
  };
}

export function launchStep(pick: CarefulStep, caps: SessionCapabilities, pending = false): { step: CarefulStep; fellBack: boolean } {
  if (caps.launch.careful[pick].ok) return { step: pick, fellBack: false };
  if (pending && NEEDS_GATE.has(pick)) return { step: pick, fellBack: false };
  if (NEEDS_GATE.has(pick) && caps.launch.careful.supervised.ok) return { step: 'supervised', fellBack: true };
  return { step: pick, fellBack: false };
}

export const stepName = (s: CarefulStep): string => CAREFUL[s].name;
