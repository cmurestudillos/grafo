import type { GraphData } from '../../shared/graph';
import type { IndexView } from './linkQueries';

export function graphOf({ database }: Pick<IndexView, 'database'>): GraphData {
  const files = database
    .prepare<[], { id: number; path: string; isNote: number }>(
      'SELECT id, path, is_note AS isNote FROM files ORDER BY path',
    )
    .all();
  const tags = new Map<number, string[]>();
  const tagRows = database.prepare<[], { id: number; key: string }>(
    'SELECT file_id AS id, key FROM tags ORDER BY key',
  );
  for (const { id, key } of tagRows.iterate()) {
    const list = tags.get(id);
    if (list) list.push(key);
    else tags.set(id, [key]);
  }
  const positions = new Map(files.map(({ id }, index) => [id, index]));
  const pairs = database
    .prepare<[], { a: number; b: number }>(
      `SELECT DISTINCT min(source_id, target_id) AS a, max(source_id, target_id) AS b
        FROM links WHERE target_id IS NOT NULL AND source_id <> target_id ORDER BY a, b`,
    )
    .all();
  return {
    nodes: files.map(({ id, path, isNote }) => ({
      path,
      isNote: isNote === 1,
      tags: tags.get(id) ?? [],
    })),
    links: pairs.flatMap(({ a, b }): [number, number][] => {
      const from = positions.get(a);
      const to = positions.get(b);
      return from === undefined || to === undefined ? [] : [[from, to]];
    }),
  };
}
