import { baseNameOf, parentOf } from './paths';
import type { EntryKind, NoteListing } from './types';

export interface TreeRow {
  kind: EntryKind;
  path: string;
  name: string;
  /** 0 en la raíz. */
  depth: number;
}

export type TreeIndex = ReadonlyMap<string, readonly Omit<TreeRow, 'depth'>[]>;

/** Agrupa el listado por carpeta: primero las subcarpetas y después las notas, en su orden. */
export function indexTree({ folders, notes }: NoteListing): TreeIndex {
  const children = new Map<string, Omit<TreeRow, 'depth'>[]>();
  const add = (parent: string, row: Omit<TreeRow, 'depth'>): void => {
    const siblings = children.get(parent);
    if (siblings) siblings.push(row);
    else children.set(parent, [row]);
  };
  for (const path of folders) add(parentOf(path), { kind: 'folder', path, name: baseNameOf(path) });
  for (const { path, name, folder } of notes) add(folder, { kind: 'note', path, name });
  return children;
}

/** Filas visibles, de arriba abajo, según las carpetas desplegadas. */
export function visibleRows(index: TreeIndex, expanded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (folder: string, depth: number): void => {
    for (const child of index.get(folder) ?? []) {
      rows.push({ ...child, depth });
      if (child.kind === 'folder' && expanded.has(child.path)) visit(child.path, depth + 1);
    }
  };
  visit('', 0);
  return rows;
}
