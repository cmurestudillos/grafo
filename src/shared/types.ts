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

export interface AppSettings {
  language: Language;
  /** Último modo usado: las notas se abren en él. */
  editorMode: EditorMode;
  recentVaults: RecentVault[];
}

export interface NoteFile {
  /** Ruta relativa a la bóveda, siempre con `/`. */
  path: string;
  /** Nombre sin la extensión `.md`. */
  name: string;
  /** Carpeta relativa a la bóveda, o cadena vacía en la raíz. */
  folder: string;
}

export interface NoteListing {
  notes: NoteFile[];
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

export type EntryKind = 'note' | 'folder';

/** Resultado de crear, renombrar o mover: la ruta final y la bóveda ya actualizada. */
export interface EntryChange {
  path: string;
  listing: NoteListing;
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
