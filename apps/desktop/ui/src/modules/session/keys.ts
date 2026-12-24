import { isMac } from '../../core/dom';
export const modKeyOf = (e: KeyboardEvent): boolean => (isMac ? e.metaKey : e.ctrlKey);
