/** Marcadores, notas diarias y plantillas de una bóveda. */
import { DEFAULT_DATE_FORMAT } from './dates';
import { relocatePath } from './paths';
import type { EntryKind } from './types';

export interface Bookmark {
  /** Un canvas cuenta como una nota: se abre igual. */
  kind: Exclude<EntryKind, 'canvas'>;
  path: string;
}

export interface DailySettings {
  /** Cadena vacía en la raíz. Se crea si no existe. */
  folder: string;
  /** Con `/` reparte las notas en carpetas. */
  format: string;
  /** Ruta de la nota que se usa como plantilla, o cadena vacía. */
  template: string;
}

export interface Organization {
  bookmarks: Bookmark[];
  daily: DailySettings;
  /** Cadena vacía si no se ha elegido. */
  templateFolder: string;
}

export const DEFAULT_ORGANIZATION: Organization = {
  bookmarks: [],
  daily: { folder: '', format: DEFAULT_DATE_FORMAT, template: '' },
  templateFolder: '',
};

/** Sigue a lo que cambia de nombre o de sitio. */
export function relocateOrganization(value: Organization, from: string, to: string): Organization {
  const move = (path: string): string => (path === '' ? '' : relocatePath(path, from, to));
  return {
    bookmarks: value.bookmarks.map((bookmark) => ({ ...bookmark, path: move(bookmark.path) })),
    daily: {
      ...value.daily,
      folder: move(value.daily.folder),
      template: move(value.daily.template),
    },
    templateFolder: move(value.templateFolder),
  };
}

export function toggleBookmark(bookmarks: readonly Bookmark[], { kind, path }: Bookmark) {
  const others = bookmarks.filter((bookmark) => bookmark.path !== path);
  return others.length < bookmarks.length ? others : [...others, { kind, path }];
}

/** Lleva un marcador a otra posición, contada antes de quitarlo. */
export function moveBookmark(bookmarks: readonly Bookmark[], from: number, to: number) {
  const moved = bookmarks[from];
  if (!moved) return [...bookmarks];
  const others = bookmarks.filter((_bookmark, index) => index !== from);
  others.splice(to > from ? to - 1 : to, 0, moved);
  return others;
}

/** Comprueba lo guardado. `null` si está dañado. */
export function parseOrganization(value: unknown): Organization | null {
  const isFields = (item: unknown): item is Record<string, unknown> =>
    typeof item === 'object' && item !== null;
  if (!isFields(value) || !isFields(value['daily']) || !Array.isArray(value['bookmarks'])) {
    return null;
  }
  const { templateFolder } = value;
  const { folder, format, template } = value['daily'];
  if (typeof templateFolder !== 'string' || typeof folder !== 'string') return null;
  if (typeof format !== 'string' || typeof template !== 'string') return null;
  const bookmarks: Bookmark[] = [];
  for (const bookmark of value['bookmarks'] as unknown[]) {
    if (!isFields(bookmark)) return null;
    const { kind, path } = bookmark;
    if ((kind !== 'note' && kind !== 'folder') || typeof path !== 'string' || path === '') {
      return null;
    }
    bookmarks.push({ kind, path });
  }
  return { bookmarks, daily: { folder, format, template }, templateFolder };
}
