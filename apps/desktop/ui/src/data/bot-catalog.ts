import type { ApprovalTier, BotConfig, BotSuggestion, Choice } from './types';

export const SUGGESTIONS: readonly BotSuggestion[] = [
  { name: 'night shift', desc: 'Works overnight and preps your morning digest', shape: 'hexagon', color: '#f5a337' },
  { name: 'inbox triage', desc: 'Sorts your email and drafts replies in your voice', shape: 'cloud', color: '#f472b6' },
  { name: 'chief of staff', desc: 'Manages your calendar and pulls your notes together', shape: 'squircle', color: '#ef4444' },
  { name: 'flaky test hunter', desc: 'Reruns failing tests and opens a fix when it finds one', shape: 'squircle', color: '#2fd26a' }
];
export const APPROVALS: readonly Choice[] = [
  { id: 'deploys', name: 'Deploying anywhere' }, { id: 'push', name: 'Pushing to protected branches' }, { id: 'network', name: 'Reaching the network' },
  { id: 'spend', name: 'Spending past the run cap', tiers: ['ask', 'block'] }, { id: 'people', name: 'Messaging people' }, { id: 'outside', name: 'Writing outside its workspace' },
  { id: 'delete', name: 'Deleting files' }, { id: 'commands', name: 'Running commands' }
];
export const OWN_SETTINGS: Pick<BotConfig, 'gov' | 'cap' | 'workspace'> = { gov: 'ungoverned', cap: '', workspace: 'worktree' };
export function tierOf(v: unknown): ApprovalTier {
  return v === false || v === 'allow' ? 'allow' : v === 'block' ? 'block' : 'ask';
}
