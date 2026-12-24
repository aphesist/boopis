import { commands, events } from './bindings';
import type { Answer, Check, EngineView, ModelsView, SetupProgress, Source, Status_Deserialize } from './bindings';
import { asHostError } from './bridge';

export type SetupStatus = Status_Deserialize;
export type { SetupProgress, ModelsView, Source };
export type SourceInfo = EngineView;

export interface SetupBridge {
  check(): Promise<Check>;
  advance(answer: Answer | null): Promise<SetupStatus>;
  source(): Promise<SourceInfo | null>;
  onProgress(cb: (p: SetupProgress) => void): Promise<() => void>;
  modelsView?(): Promise<ModelsView>;
  reopen?(): Promise<void>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriSetupBridge(): SetupBridge {
  return {
    check: () => call(commands.setupCheck(null)),
    advance: async (answer) => (await call(commands.setupAdvance(null, answer))) as SetupStatus,
    source: () => Promise.resolve(commands.engineSourceGet()).catch(() => null),
    onProgress: (cb) => events.setupProgress.listen((e) => { cb(e.payload); }),
    modelsView: () => call(commands.setupModelsView(null)),
    reopen: reopenModels
  };
}

export async function reopenModels(): Promise<void> {
  await call(commands.setupReopenModels(null));
}

export const loadModelsView = (): Promise<ModelsView> => call(commands.setupModelsView(null));

export const setHeavy = (id: string, on: boolean): Promise<ModelsView> => call(commands.setupSetHeavy(id, on, null));
