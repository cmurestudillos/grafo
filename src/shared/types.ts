export const LANGUAGES = ['es', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export interface RecentVault {
  /** Ruta absoluta en el sistema del usuario. */
  path: string;
  name: string;
  /** Milisegundos desde la época Unix. */
  lastOpened: number;
}

export interface AppSettings {
  language: Language;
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
  /** Carpetas que no se pudieron leer. */
  unreadableFolders: string[];
}

export interface OpenedVault extends NoteListing {
  path: string;
  name: string;
}
