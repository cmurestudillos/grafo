import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import type Database from 'better-sqlite3';
import { createLinkResolver, type LinkResolver, type LinkTarget } from '../../shared/links';
import { parseNote } from '../../shared/parser';
import { foldCase, noteNameOf } from '../../shared/paths';
import type { IndexStats } from '../../shared/types';
import { deleteDatabase, openDatabase } from './database';
import type { IndexView } from './linkQueries';
import { scanVault, stampOf, type FileStamp } from './scanVault';

/** Notas por transacción: entre lote y lote se atienden los mensajes y se informa del avance. */
const BATCH_SIZE = 100;

interface FileRow extends FileStamp {
  id: number;
  path: string;
  hash: string | null;
}

interface LinkRow extends LinkTarget {
  rowid: number;
  source: string;
  target_id: number | null;
}

export interface SyncOptions {
  onProgress?: (done: number, total: number) => void;
  /** Si devuelve `true`, se para tras el lote en curso. Lo pendiente queda para la próxima revisión. */
  isCancelled?: () => boolean;
}

/** El índice de una bóveda. Solo lee las notas, nunca las modifica. */
export class VaultIndex {
  readonly #root: string;
  readonly #file: string;
  #database: Database.Database;
  /** Han cambiado los archivos o los aliases: cualquier enlace puede tener otro destino. */
  #targetsChanged = true;
  /** Se rehace cuando cambian los archivos o los aliases. */
  #resolver: LinkResolver | null = null;

  constructor(root: string, file: string) {
    this.#root = root;
    this.#file = file;
    this.#database = openDatabase(file);
  }

  /** Compara la bóveda con el índice. `changed` se lee de nuevo aunque parezca igual. */
  async scan(changed: ReadonlySet<string> = new Set(), options: SyncOptions = {}): Promise<void> {
    const onDisk = scanVault(this.#root);
    const known = new Map(this.#files().map((row) => [row.path, row]));

    const removed = [...known.values()].filter(({ path }) => !onDisk.has(path));
    const added = [...onDisk].filter(([path]) => !known.has(path));
    this.#transaction(() => {
      const remove = this.#database.prepare('DELETE FROM files WHERE id = ?');
      for (const { id } of removed) remove.run(id);
      // Se guardan sin huella ni fecha: si el proceso se corta, siguen pendientes de leer.
      const insert = this.#database.prepare(
        'INSERT INTO files (path, is_note, size, mtime, ctime) VALUES (?, ?, -1, 0, 0)',
      );
      for (const [path, { isNote }] of added) insert.run(path, isNote ? 1 : 0);
    });
    if (removed.length > 0 || added.length > 0) this.#invalidateTargets();

    const pending = [...onDisk]
      .filter(([path, file]) => {
        if (!file.isNote) return false;
        const row = known.get(path);
        return !row || row.hash === null || changed.has(path) || !isSameStamp(row, file);
      })
      .map(([path]) => path);
    await this.#read(pending, options);
  }

  /** Vuelve a leer solo las notas indicadas. Si alguna es nueva o ya no está, lo revisa todo. */
  async update(paths: ReadonlySet<string>, options: SyncOptions = {}): Promise<void> {
    const find = this.#database.prepare('SELECT 1 FROM files WHERE path = ?');
    const isKnown = (path: string): boolean =>
      find.get(path) !== undefined && stampOf(join(this.#root, path)) !== null;
    if ([...paths].every(isKnown)) await this.#read([...paths], options);
    else await this.scan(paths, options);
  }

  /** Borra el índice y lo crea de nuevo a partir de las notas. */
  async rebuild(options: SyncOptions = {}): Promise<void> {
    this.close();
    deleteDatabase(this.#file);
    this.#database = openDatabase(this.#file);
    this.#invalidateTargets();
    await this.scan(new Set(), options);
  }

  stats(): IndexStats {
    return this.#database
      .prepare<[], IndexStats>(
        `SELECT
          (SELECT count(*) FROM files WHERE is_note = 1) AS notes,
          (SELECT count(*) FROM links) AS links,
          (SELECT count(*) FROM links WHERE target_id IS NULL) AS brokenLinks,
          (SELECT count(DISTINCT key) FROM tags) AS tags`,
      )
      .get() as IndexStats;
  }

  resolve(source: string, links: readonly LinkTarget[]): (string | null)[] {
    const { resolver } = this.view();
    return links.map((link) => resolver(link, source));
  }

  /** Para las consultas de `linkQueries`. No se debe guardar: regenerar el índice la invalida. */
  view(): IndexView {
    this.#resolver ??= this.#createResolver();
    return { root: this.#root, database: this.#database, resolver: this.#resolver };
  }

  close(): void {
    this.#database.close();
  }

  #invalidateTargets(): void {
    this.#targetsChanged = true;
    this.#resolver = null;
  }

  #createResolver(): LinkResolver {
    return createLinkResolver({
      files: this.#files().map(({ path }) => path),
      aliases: this.#database
        .prepare<[], { alias: string; path: string }>(
          'SELECT name AS alias, path FROM aliases JOIN files ON files.id = file_id',
        )
        .all(),
    });
  }

  #files(): FileRow[] {
    return this.#database
      .prepare<[], FileRow>('SELECT id, path, size, mtime, ctime, hash FROM files')
      .all();
  }

  async #read(paths: string[], { onProgress, isCancelled }: SyncOptions): Promise<void> {
    const reread = new Set<number>();
    for (let done = 0; done < paths.length; done += BATCH_SIZE) {
      onProgress?.(done, paths.length);
      await setImmediate();
      if (isCancelled?.()) return;
      this.#transaction(() => {
        for (const path of paths.slice(done, done + BATCH_SIZE)) {
          const id = this.#readNote(path);
          if (id !== null) reread.add(id);
        }
      });
    }
    this.#resolveLinks(this.#targetsChanged ? null : reread);
    this.#targetsChanged = false;
  }

  /** Devuelve el identificador de la nota si su contenido ha cambiado. */
  #readNote(path: string): number | null {
    const row = this.#database
      .prepare<[string], FileRow>(
        'SELECT id, path, size, mtime, ctime, hash FROM files WHERE path = ?',
      )
      .get(path);
    if (!row) return null;

    // La fecha se toma antes de leer: si la nota cambia entre medias, se volverá a leer.
    let stamp: FileStamp | null = null;
    let bytes: Buffer | null = null;
    try {
      stamp = stampOf(join(this.#root, path));
      if (stamp) bytes = readFileSync(join(this.#root, path));
    } catch {
      // Sin permiso o borrada ahora mismo: queda sin huella y se reintenta en la próxima revisión.
    }
    const hash = bytes === null ? null : createHash('sha256').update(bytes).digest('hex');
    this.#database
      .prepare('UPDATE files SET size = ?, mtime = ?, ctime = ?, hash = ? WHERE id = ?')
      .run(stamp?.size ?? -1, stamp?.mtime ?? 0, stamp?.ctime ?? 0, hash, row.id);
    if (hash !== null && hash === row.hash) return null;

    this.#store(row.id, path, bytes === null ? null : decode(bytes));
    return row.id;
  }

  /** `text` es `null` si no se puede leer: la nota existe y se puede enlazar. */
  #store(id: number, path: string, text: string | null): void {
    const database = this.#database;
    const note = text === null ? null : parseNote(text);
    database.prepare('DELETE FROM note_text WHERE rowid = ?').run(id);
    database
      .prepare('INSERT INTO note_text (rowid, name, body) VALUES (?, ?, ?)')
      .run(id, noteNameOf(path), text ?? '');
    const aliasesBefore = database
      .prepare<[number], string>('SELECT name FROM aliases WHERE file_id = ? ORDER BY rowid')
      .pluck()
      .all(id);
    const aliases = note?.aliases ?? [];
    if (JSON.stringify(aliases) !== JSON.stringify(aliasesBefore)) this.#invalidateTargets();

    database.prepare('DELETE FROM links WHERE source_id = ?').run(id);
    for (const table of ['tags', 'aliases', 'headings', 'blocks']) {
      database.prepare(`DELETE FROM ${table} WHERE file_id = ?`).run(id);
    }
    if (!note) return;

    const addLink = database.prepare(
      `INSERT INTO links
        (source_id, kind, embed, target, heading, block, alias, start, "end", line)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const link of note.links) {
      const { kind, embed, target, heading, block, alias, start, end, line } = link;
      addLink.run(id, kind, embed ? 1 : 0, target, heading, block, alias, start, end, line);
    }
    const addTag = database.prepare('INSERT INTO tags (file_id, name, key) VALUES (?, ?, ?)');
    for (const tag of note.tags) addTag.run(id, tag, foldCase(tag));
    const addAlias = database.prepare('INSERT INTO aliases (file_id, name) VALUES (?, ?)');
    for (const alias of aliases) addAlias.run(id, alias);
    const addHeading = database.prepare(
      'INSERT INTO headings (file_id, level, text, line) VALUES (?, ?, ?, ?)',
    );
    for (const { level, text, line } of note.headings) addHeading.run(id, level, text, line);
    const addBlock = database.prepare('INSERT INTO blocks (file_id, name, line) VALUES (?, ?, ?)');
    for (const block of note.blocks) addBlock.run(id, block.id, block.line);
  }

  /** `sources` limita el trabajo a los enlaces de esas notas; `null` los revisa todos. */
  #resolveLinks(sources: ReadonlySet<number> | null): void {
    if (sources?.size === 0) return;
    const select = `SELECT links.rowid, kind, target, target_id, files.path AS source
      FROM links JOIN files ON files.id = source_id`;
    const links =
      sources === null
        ? this.#database.prepare<[], LinkRow>(select).all()
        : [...sources].flatMap((id) =>
            this.#database.prepare<[number], LinkRow>(`${select} WHERE source_id = ?`).all(id),
          );
    if (links.length === 0) return;

    const ids = new Map(this.#files().map(({ id, path }) => [path, id]));
    this.#resolver ??= this.#createResolver();
    const resolve = this.#resolver;
    this.#transaction(() => {
      const update = this.#database.prepare('UPDATE links SET target_id = ? WHERE rowid = ?');
      for (const { rowid, source, target_id, ...link } of links) {
        const path = resolve(link, source);
        const id = path === null ? null : (ids.get(path) ?? null);
        if (id !== target_id) update.run(id, rowid);
      }
    });
  }

  #transaction(operation: () => void): void {
    this.#database.transaction(operation)();
  }
}

/** `null` si no es texto UTF-8. */
function decode(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

function isSameStamp(a: FileStamp, b: FileStamp): boolean {
  return a.size === b.size && a.mtime === b.mtime && a.ctime === b.ctime;
}
