import type { Unsubscribe, Watch } from './provider';

export interface Rule {
  id: string;
  type: 'ask' | 'exception';
  text: string;
  enabled: boolean;
  state?: 'active' | 'draft';
  source: 'default' | 'owner' | 'card' | 'chat';
  bots: readonly string[] | null;
  kinds: readonly string[];
  excepts?: readonly string[];
  match?: readonly string[];
  edited?: boolean;
}
export interface RulesReviewer { mode: 'auto' | 'pinned'; provider: string | null; model: string | null }
export interface RulesView {
  revision: number;
  rules: readonly Rule[];
  removedDefaults: readonly string[];
  reviewer: RulesReviewer;
  reviewerStatus: 'ok' | 'none' | 'failing';
  changedOutside: boolean;
}
export interface ReviewerChoice { provider: string; model: string; estimateUsd: number | null }

export interface RulesSource {
  get(): Promise<RulesView>;
  put(rule: Partial<Rule> & { text: string; type: Rule['type'] }, revision: number): Promise<{ revision: number; id: string }>;
  setEnabled(id: string, enabled: boolean, revision: number): Promise<number>;
  remove(id: string, revision: number): Promise<{ revision: number; undo: string }>;
  undo(token: string): Promise<number>;
  restoreDefaults(): Promise<number>;
  acceptOutside(): Promise<RulesView>;
  discardOutside(): Promise<RulesView>;
  kinds(text: string): Promise<{ kinds: readonly string[] | null; why?: string }>;
  reviewers(): Promise<readonly ReviewerChoice[]>;
  setReviewer(mode: 'auto' | 'pinned', choice: ReviewerChoice | null): Promise<readonly string[]>;
  onChangedOutside(fn: () => void): Unsubscribe;
}

export interface SpeechModel {
  id: string;
  size: number;
  state: 'absent' | 'fetching' | 'ready';
  done: number;
  failed: string | null;
  language: string | null;
}
export type VoiceProvider = 'elevenlabs' | 'fish_audio' | 'local';
export interface VoiceSettings { provider: VoiceProvider | null; localUrl: string | null }

export interface SpeechSource {
  model(): Promise<SpeechModel>;
  fetchModel(): Promise<SpeechModel>;
  deleteModel(): Promise<SpeechModel>;
  voice(): Promise<VoiceSettings>;
  setVoice(v: VoiceSettings): Promise<VoiceSettings>;
  hasKey(provider: Exclude<VoiceProvider, 'local'>): Promise<boolean>;
  setKey(provider: Exclude<VoiceProvider, 'local'>, key: string): Promise<void>;
  deleteKey(provider: Exclude<VoiceProvider, 'local'>): Promise<void>;
  ready: Watch<boolean>;
}
