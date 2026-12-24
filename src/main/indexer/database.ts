import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/** Al cambiar el esquema o el parser hay que subirla: el índice se regenera solo. */
const SCHEMA_VERSION = 3;

const SCHEMA = `
  CREATE TABLE files (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    is_note INTEGER NOT NULL,
    size INTEGER NOT NULL,
    mtime REAL NOT NULL,
    ctime REAL NOT NULL,
    -- SHA-256 del contenido. NULL si es un adjunto o no se pudo leer.
    hash TEXT
  ) STRICT;

  CREATE TABLE links (
    source_id INTEGER NOT NULL REFERENCES files ON DELETE CASCADE,
    -- NULL si el enlace está roto.
    target_id INTEGER REFERENCES files ON DELETE SET NULL,
    kind TEXT NOT NULL,
    embed INTEGER NOT NULL,
    target TEXT NOT NULL,
    heading TEXT,
    block TEXT,
    alias TEXT,
    start INTEGER NOT NULL,
    "end" INTEGER NOT NULL,
    line INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX links_source ON links (source_id);
  CREATE INDEX links_target ON links (target_id);

  CREATE TABLE tags (
    file_id INTEGER NOT NULL REFERENCES files ON DELETE CASCADE,
    name TEXT NOT NULL,
    -- Para comparar sin distinguir mayúsculas.
    key TEXT NOT NULL,
    PRIMARY KEY (key, file_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX tags_file ON tags (file_id);

  CREATE TABLE aliases (
    file_id INTEGER NOT NULL REFERENCES files ON DELETE CASCADE,
    name TEXT NOT NULL
  ) STRICT;
  CREATE INDEX aliases_file ON aliases (file_id);

  CREATE TABLE headings (
    file_id INTEGER NOT NULL REFERENCES files ON DELETE CASCADE,
    level INTEGER NOT NULL,
    text TEXT NOT NULL,
    line INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX headings_file ON headings (file_id);

  CREATE TABLE blocks (
    file_id INTEGER NOT NULL REFERENCES files ON DELETE CASCADE,
    name TEXT NOT NULL,
    line INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX blocks_file ON blocks (file_id);

  -- rowid es el identificador del archivo.
  CREATE VIRTUAL TABLE note_text USING fts5 (
    name, body, tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER files_deleted AFTER DELETE ON files BEGIN
    DELETE FROM note_text WHERE rowid = old.id;
  END;

  PRAGMA user_version = ${SCHEMA_VERSION};
`;

/** Abre el índice. Si está dañado o es de otra versión, empieza uno vacío. */
export function openDatabase(file: string): Database.Database {
  mkdirSync(dirname(file), { recursive: true });
  const existing = openExisting(file);
  if (existing) return existing;
  deleteDatabase(file);
  const database = new Database(file);
  try {
    configure(database);
    database.exec(`BEGIN; ${SCHEMA} COMMIT;`);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/** `null` si todavía no hay índice o es de otra versión. */
export function openForReading(file: string): Database.Database | null {
  let database: Database.Database;
  try {
    database = new Database(file, { readonly: true });
  } catch {
    return null;
  }
  if (database.pragma('user_version', { simple: true }) === SCHEMA_VERSION) return database;
  database.close();
  return null;
}

export function deleteDatabase(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
}

export function isDamaged(error: unknown): boolean {
  return (
    error instanceof Database.SqliteError &&
    (error.code.startsWith('SQLITE_CORRUPT') || error.code === 'SQLITE_NOTADB')
  );
}

function openExisting(file: string): Database.Database | null {
  let database: Database.Database | undefined;
  try {
    database = new Database(file);
    configure(database);
    if (
      database.pragma('user_version', { simple: true }) === SCHEMA_VERSION &&
      database.pragma('quick_check', { simple: true }) === 'ok'
    ) {
      return database;
    }
  } catch (error) {
    if (!isDamaged(error)) {
      database?.close();
      throw error;
    }
  }
  database?.close();
  return null;
}

function configure(database: Database.Database): void {
  database.pragma('journal_mode = WAL');
  // Perder lo último en un apagón no importa: se vuelve a leer de las notas.
  database.pragma('synchronous = NORMAL');
  database.pragma('foreign_keys = ON');
}
