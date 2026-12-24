import { join, normalize, sep } from 'node:path';

export function insideOf(root, path) {
  const file = normalize(join(root, path));
  return file === root || file.startsWith(root + sep) ? file : null;
}
