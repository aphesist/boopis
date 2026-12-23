export type Paint = 'gpu' | 'cpu' | 'unknown';
export type MovesForm = 'full' | 'dip';
export interface MotionFacts { paint: Paint; asked: MovesForm | null }
export interface MotionInUse { moves: MovesForm; why: 'asked' | Paint }

export function setMotionFacts(f: MotionFacts): void {
  const d = document.documentElement.dataset;
  d['paint'] = f.paint;
  d['moves'] = f.asked ?? (f.paint === 'gpu' ? 'full' : 'dip');
  d['movesWhy'] = f.asked ? 'asked' : f.paint;
}
export function motionInUse(): MotionInUse {
  const d = document.documentElement.dataset, why = d['movesWhy'];
  return { moves: d['moves'] === 'full' ? 'full' : 'dip', why: why === 'asked' || why === 'gpu' || why === 'cpu' ? why : 'unknown' };
}
export const composited = (): boolean => document.documentElement.dataset['paint'] === 'gpu';
