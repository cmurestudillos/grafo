import type { TagCount } from '../../shared/types';
import type { IndexView } from './linkQueries';

/** Todos los tags, también los que solo existen como padres de otros. */
export function tagsOf({ database }: Pick<IndexView, 'database'>): TagCount[] {
  const rows = database.prepare<[], { id: number; name: string; key: string }>(
    'SELECT file_id AS id, name, key FROM tags ORDER BY key, name',
  );
  const found = new Map<string, { tag: string; files: Set<number> }>();
  for (const { id, name, key } of rows.iterate()) {
    const names = name.split('/');
    const keys = key.split('/');
    for (let depth = 1; depth <= keys.length; depth++) {
      const prefix = keys.slice(0, depth).join('/');
      const entry = found.get(prefix);
      if (entry) entry.files.add(id);
      else found.set(prefix, { tag: names.slice(0, depth).join('/'), files: new Set([id]) });
    }
  }
  return [...found.values()].map(({ tag, files }) => ({ tag, notes: files.size }));
}
