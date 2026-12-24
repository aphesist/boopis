import { emit } from '../../core/bus';

const subs = new Set<() => void>();
export const onChanged = (fn: () => void): void => { subs.add(fn); };
export const changed = (): void => { subs.forEach((f) => f()); };
const setAttention = (count: number): void => emit('hx:attention', { source: 'session', count, tab: 'session' });
let counter: () => number = () => 0, said = -1;
export const setCounter = (fn: () => number): void => { counter = fn; };
export const reportAttention = (): void => { const n = counter(); if (n !== said) { said = n; setAttention(n); } };
