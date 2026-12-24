/** Versiones anteriores de los archivos, comprimidas y fuera de la bóveda. */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { GrafoError } from '../shared/errors';
import { DOCUMENT_EXTENSION, isInside, relocatePath } from '../shared/paths';
import type { HistoryFile, SnapshotSettings, Version } from '../shared/snapshots';

export const MAX_VAULT_BYTES = 500 * 1024 * 1024;
const PRUNE_INTERVAL_MS = 60 * 60 * 1_000;
const CONCURRENCY = 16;
const MINUTE_MS = 60 * 1_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Guarda la ruta del archivo: el nombre de la carpeta es solo su huella. */
const PATH_FILE = 'path.txt';
const VERSION_FILE = /^(\d+)\.gz$/;

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const digest = (text: string): string => createHash('sha256').update(text).digest('hex');

interface Stored extends Version {
  file: string;
}

export class SnapshotStore {
  readonly #folder: string;
  readonly #settings: () => SnapshotSettings;
  readonly #maxBytes: number;
  /** Lo que ocupa cada bóveda y cuándo se limpió. */
  readonly #usage = new Map<string, { bytes: number; prunedAt: number }>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(folder: string, settings: () => SnapshotSettings, maxBytes = MAX_VAULT_BYTES) {
    this.#folder = folder;
    this.#settings = settings;
    this.#maxBytes = maxBytes;
  }

  /**
   * Guarda lo que tenía el archivo antes de un cambio. No hace nada si la última versión es
   * reciente, salvo con `isForced`, ni si es igual. Nunca falla: no debe impedir el cambio.
   */
  keep(
    root: string,
    path: string,
    text: string,
    isForced = false,
    now = Date.now(),
  ): Promise<void> {
    return this.#enqueue(async () => {
      const folder = this.#folderOf(root, path);
      const [last] = await versionsIn(folder);
      if (last) {
        const elapsed = now - last.at;
        const interval = this.#settings().minutes * MINUTE_MS;
        if (!isForced && elapsed >= 0 && elapsed < interval) return;
        // Una versión dañada no impide guardar otra.
        if ((await contentOf(folder, last.at).catch(() => null)) === text) return;
      } else {
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, PATH_FILE), path, 'utf8');
      }
      const bytes = await compress(Buffer.from(text, 'utf8'));
      const file = join(folder, `${Math.max(now, (last?.at ?? 0) + 1)}.gz`);
      const temporary = join(folder, `${randomUUID()}.tmp`);
      await writeFile(temporary, bytes);
      await rename(temporary, file);

      const usage = this.#usage.get(root);
      if (usage) usage.bytes += bytes.length;
      const isDue = !usage || now - usage.prunedAt > PRUNE_INTERVAL_MS;
      // Aparte: el guardado que ha pedido esta versión no tiene que esperar a la limpieza.
      if (isDue || usage.bytes > this.#maxBytes) void this.#enqueue(() => this.#prune(root, now));
    }).catch((error: unknown) => {
      console.error('[snapshots]', error);
    });
  }

  /** Archivos con alguna versión, también los que ya no existen. */
  files(root: string): Promise<HistoryFile[]> {
    return this.#enqueue(async () => {
      const files: HistoryFile[] = [];
      await forEach(await this.#foldersOf(this.#vaultFolder(root)), async (folder) => {
        const [path, versions] = await Promise.all([pathOf(folder), versionsIn(folder)]);
        const [last] = versions;
        if (path !== null && last) files.push({ path, count: versions.length, last: last.at });
      });
      return files.sort((a, b) => b.last - a.last);
    });
  }

  /** La más reciente primero. */
  versions(root: string, path: string): Promise<Version[]> {
    return this.#enqueue(async () => {
      const stored = await versionsIn(this.#folderOf(root, path));
      return Promise.all(
        stored.map(async ({ at, file }) => ({ at, size: (await stat(file)).size })),
      );
    });
  }

  read(root: string, path: string, at: number): Promise<string> {
    return this.#enqueue(async () => {
      try {
        return await contentOf(this.#folderOf(root, path), at);
      } catch (error) {
        throw new GrafoError('version-not-found', { cause: error });
      }
    });
  }

  /** El historial sigue al archivo, o a todos los de una carpeta, cuando cambia de ruta. */
  relocate(root: string, from: string, to: string): Promise<void> {
    return this.#enqueue(async () => {
      if (from === to) return;
      // Con un solo archivo se sabe dónde está; con una carpeta hay que mirarlos todos.
      const folders = DOCUMENT_EXTENSION.test(from)
        ? [this.#folderOf(root, from)]
        : await this.#foldersOf(this.#vaultFolder(root));
      const affected: { folder: string; path: string }[] = [];
      await forEach(folders, async (folder) => {
        const path = await pathOf(folder);
        if (path !== null && isInside(path, from)) affected.push({ folder, path });
      });
      for (const { folder, path } of affected) {
        const moved = relocatePath(path, from, to);
        const target = this.#folderOf(root, moved);
        await mkdir(target, { recursive: true });
        await writeFile(join(target, PATH_FILE), moved, 'utf8');
        // Puede haber versiones de un archivo borrado que tenía esa misma ruta: se juntan.
        for (const { at, file } of await versionsIn(folder)) {
          await rename(file, join(target, `${at}.gz`));
        }
        await rm(folder, { recursive: true, force: true });
      }
    }).catch((error: unknown) => {
      console.error('[snapshots]', error);
    });
  }

  /** Borra lo antiguo de todas las bóvedas, también de las que ya no se abren. */
  pruneAll(now = Date.now()): Promise<void> {
    return this.#enqueue(async () => {
      for (const vault of await this.#foldersOf(this.#folder)) await this.#pruneFolder(vault, now);
    }).catch((error: unknown) => {
      console.error('[snapshots]', error);
    });
  }

  async #prune(root: string, now: number): Promise<void> {
    const bytes = await this.#pruneFolder(this.#vaultFolder(root), now);
    this.#usage.set(root, { bytes, prunedAt: now });
  }

  /** Quita lo que pasa de los días elegidos y, si aún ocupa demasiado, lo más antiguo. */
  async #pruneFolder(vault: string, now: number): Promise<number> {
    const oldest = now - this.#settings().days * DAY_MS;
    const kept: (Stored & { folder: string })[] = [];
    const touched = new Set<string>();
    for (const folder of await this.#foldersOf(vault)) {
      const versions = await versionsIn(folder);
      if (versions.length === 0) touched.add(folder);
      for (const { at, file } of versions) {
        if (at < oldest) {
          await rm(file, { force: true });
          touched.add(folder);
        } else kept.push({ at, file, folder, size: (await stat(file)).size });
      }
    }
    let total = kept.reduce((sum, { size }) => sum + size, 0);
    if (total > this.#maxBytes) {
      kept.sort((a, b) => a.at - b.at);
      // Se deja sitio: si no, habría que repetirlo en cada guardado.
      while (total > this.#maxBytes * 0.9) {
        const version = kept.shift();
        if (!version) break;
        await rm(version.file, { force: true });
        touched.add(version.folder);
        total -= version.size;
      }
    }
    for (const folder of touched) {
      if ((await versionsIn(folder)).length > 0) continue;
      await rm(join(folder, PATH_FILE), { force: true });
      await rmdir(folder).catch(() => undefined);
    }
    return total;
  }

  #vaultFolder(root: string): string {
    return join(this.#folder, digest(root));
  }

  #folderOf(root: string, path: string): string {
    return join(this.#vaultFolder(root), digest(path.normalize('NFC')));
  }

  async #foldersOf(parent: string): Promise<string[]> {
    const names = await readdir(parent).catch(() => []);
    return names.filter((name) => /^[\da-f]{64}$/.test(name)).map((name) => join(parent, name));
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}

/** Varios a la vez, pero no todos: el sistema limita los archivos abiertos. */
async function forEach<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const work = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
}

async function versionsIn(folder: string): Promise<{ at: number; file: string }[]> {
  const names = await readdir(folder).catch(() => []);
  return names
    .flatMap((name) => {
      const at = VERSION_FILE.exec(name)?.[1];
      return at === undefined ? [] : [{ at: Number(at), file: join(folder, name) }];
    })
    .sort((a, b) => b.at - a.at);
}

async function pathOf(folder: string): Promise<string | null> {
  return readFile(join(folder, PATH_FILE), 'utf8').catch(() => null);
}

async function contentOf(folder: string, at: number): Promise<string> {
  return (await decompress(await readFile(join(folder, `${at}.gz`)))).toString('utf8');
}
