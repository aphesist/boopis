import type { SessionSummary } from '../../data';

export type Section = 'needs' | 'working' | 'pinned' | 'recent';
export const SECTION_TITLES: Readonly<Record<Section, string>> = { needs: 'Needs you', working: 'Working', pinned: 'Pinned', recent: 'Recent' };
export const SECTIONS: readonly Section[] = ['needs', 'working', 'pinned', 'recent'];
export const sectionOf = (s: SessionSummary): Section => (s.needs === 'approval' ? 'needs' : s.running ? 'working' : s.needs ? 'needs' : s.pinned ? 'pinned' : 'recent');
export const needWord = (s: SessionSummary): string => (s.needs === 'approval' ? 'Approval' : s.needs === 'question' ? 'Question' : '');
