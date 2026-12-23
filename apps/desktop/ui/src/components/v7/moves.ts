type Paint = 'gpu' | 'cpu' | 'unknown';
type MovesForm = 'full' | 'dip' | 'none';
export interface MotionFacts { paint: Paint; asked: MovesForm | null }
export interface MotionInUse { moves: MovesForm; why: 'asked' | Paint }

export function setMotionFacts(f: MotionFacts): void {
  const d = document.documentElement.dataset;
  d['paint'] = f.paint;
  d['moves'] = f.asked ?? (f.paint === 'gpu' ? 'full' : 'none');
  d['movesWhy'] = f.asked ? 'asked' : f.paint;
}
export function motionInUse(): MotionInUse {
  const d = document.documentElement.dataset, why = d['movesWhy'], moves = d['moves'];
  return { moves: moves === 'full' || moves === 'dip' ? moves : 'none', why: why === 'asked' || why === 'gpu' || why === 'cpu' ? why : 'unknown' };
}
export const composited = (): boolean => document.documentElement.dataset['paint'] === 'gpu';
