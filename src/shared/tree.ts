import { baseNameOf, parentOf } from './paths';
import type { EntryKind, NoteFile, NoteListing } from './types';

export interface TreeRow {
  kind: EntryKind;
  path: string;
  name: string;
  /** 0 en la raíz. */
  depth: number;
}

export type TreeIndex = ReadonlyMap<string, readonly Omit<TreeRow, 'depth'>[]>;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Notas y canvas: todo lo que se abre en una pestaña, por orden. */
export function documentsOf({
  notes,
  canvases,
}: Pick<NoteListing, 'notes' | 'canvases'>): NoteFile[] {
  if (canvases.length === 0) return notes;
  return [...notes, ...canvases].sort((a, b) => collator.compare(a.path, b.path));
}

/** Agrupa el listado por carpeta: primero las subcarpetas y después lo demás, en su orden. */
export function indexTree(listing: Omit<NoteListing, 'unreadableFolders'>): TreeIndex {
  const children = new Map<string, Omit<TreeRow, 'depth'>[]>();
  const add = (parent: string, row: Omit<TreeRow, 'depth'>): void => {
    const siblings = children.get(parent);
    if (siblings) siblings.push(row);
    else children.set(parent, [row]);
  };
  for (const path of listing.folders)
    add(parentOf(path), { kind: 'folder', path, name: baseNameOf(path) });
  const canvases = new Set(listing.canvases);
  for (const file of documentsOf(listing)) {
    const kind = canvases.has(file) ? 'canvas' : 'note';
    add(file.folder, { kind, path: file.path, name: file.name });
  }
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
