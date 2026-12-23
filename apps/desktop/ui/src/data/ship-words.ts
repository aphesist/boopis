export interface Unsaved { files: readonly string[]; why?: string | undefined }
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
export function unsavedWords(u: Unsaved): string {
  const n = u.files.length;
  const what = n === 1 ? (u.files[0] as string).split(/[\\/]/).pop() : n ? n + ' files' : 'This change';
  return what + ' cannot be undone: ' + (u.why ? lower(u.why) : 'no checkpoint was made.');
}
