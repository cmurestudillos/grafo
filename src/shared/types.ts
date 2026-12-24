import type { Context } from './mentions';
import type { Preferences } from './preferences';

export const LANGUAGES = ['es', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export const EDITOR_MODES = ['source', 'live', 'reading'] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

export interface RecentVault {
  /** Ruta absoluta en el sistema del usuario. */
  path: string;
  name: string;
  /** Milisegundos desde la época Unix. */
  lastOpened: number;
  /** Relativa a la bóveda. Sin ella, se elige al guardar el primer adjunto. */
  attachmentFolder?: string;
}

export interface AppSettings extends Preferences {
  language: Language;
  /** Último modo usado: las notas se abren en él. */
  editorMode: EditorMode;
  /** Si se ve el panel de enlaces. */
  linksPanel: boolean;
  recentVaults: RecentVault[];
}

export interface NoteFile {
  /** Ruta relativa a la bóveda, siempre con `/`. */
  path: string;
  /** Nombre sin la extensión, `.md` o `.canvas`. */
  name: string;
  /** Carpeta relativa a la bóveda, o cadena vacía en la raíz. */
  folder: string;
}

export interface NoteListing {
  notes: NoteFile[];
  canvases: NoteFile[];
  /** Rutas relativas de todas las carpetas visibles, también las vacías. */
  folders: string[];
  /** Carpetas que no se pudieron leer. */
  unreadableFolders: string[];
}

export interface OpenedVault extends NoteListing {
  path: string;
  name: string;
}

export interface NoteContent {
  text: string;
  /** Huella del contenido en disco. Cambia si el archivo cambia. */
  version: string;
}

export type SaveResult =
  | { status: 'saved'; version: string }
  /** No se ha escrito nada. `disk` es `null` si el archivo ya no existe. */
  | { status: 'conflict'; disk: NoteContent | null };

export type EntryKind = 'note' | 'canvas' | 'folder';

/** Resultado de crear, renombrar o mover: la ruta final y la bóveda ya actualizada. */
export interface EntryChange {
  path: string;
  listing: NoteListing;
}

/** Resultado de renombrar o mover, y de deshacerlo. */
export interface EntryMove extends EntryChange {
  /** Notas en las que se han actualizado enlaces. */
  updated: number;
  /** Notas con enlaces que no se han podido actualizar. */
  skipped: string[];
  /** Al deshacer: notas editadas después, que conservan lo escrito. */
  kept: string[];
  /** Sin índice no se sabe qué enlaces hay: solo se ha movido el elemento. */
  isIndexed: boolean;
  /** Para `entry:undo-move`. `null` si no se ha cambiado ningún enlace. */
  undoId: string | null;
}

/** Enlace o mención en otra nota, con el texto que lo rodea. */
export interface Excerpt extends Context {
  path: string;
  line: number;
  start: number;
  end: number;
}

export interface OutgoingLink {
  kind: 'wikilink' | 'markdown';
  target: string;
  /** `null` si está roto. */
  path: string | null;
}

export interface NoteLinks {
  /** `total` cuenta también los que no caben en `items`. */
  backlinks: { items: Excerpt[]; total: number };
  /** Uno por destino. */
  outgoing: OutgoingLink[];
}

export interface Mention extends Excerpt {
  /** Huella de la nota en la que está. */
  version: string;
}

export type MentionRef = Pick<Mention, 'path' | 'version' | 'start' | 'end'>;

export interface Mentions {
  items: Mention[];
  isTruncated: boolean;
}

export interface LinkSuggestion {
  label: string;
  /** Lo que se escribe entre `[[` y `]]`. */
  insert: string;
  detail: string;
}

/** Partes de una nota que se pueden enlazar. */
export interface LinkParts {
  headings: string[];
  blocks: string[];
}

export interface NoteAlias {
  alias: string;
  path: string;
}

export interface TagCount {
  /** Sin `#`. Los anidados llevan la ruta entera: `a/b`. */
  tag: string;
  /** Notas que lo tienen, él o uno anidado. */
  notes: number;
}

export interface SearchExcerpt extends Context {
  line: number;
}

export interface FoundNote {
  path: string;
  /** Vacío si solo coinciden el nombre, la ruta o los tags. */
  excerpts: SearchExcerpt[];
  /** Hay más líneas que las que se muestran. */
  hasMore: boolean;
}

export interface SearchResults {
  notes: FoundNote[];
  /** Hay más notas que las que se muestran. */
  isTruncated: boolean;
}

export interface IndexStats {
  notes: number;
  links: number;
  /** Enlaces cuyo archivo no existe. */
  brokenLinks: number;
  tags: number;
}

export type IndexStatus =
  | { state: 'indexing'; done: number; total: number }
  | { state: 'ready'; stats: IndexStats }
  | { state: 'failed' };

export interface VaultChange {
  /** `null` si solo ha cambiado el contenido de alguna nota. */
  listing: NoteListing | null;
  changedNotes: string[];
}
