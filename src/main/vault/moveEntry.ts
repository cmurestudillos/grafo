/** Renombrar y mover sin romper enlaces, con copia previa de las notas afectadas. */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GrafoError } from '../../shared/errors';
import { relocatePath } from '../../shared/paths';
import type { EntryMove } from '../../shared/types';
import type { MovePlan } from '../indexer/linkQueries';
import { readNote, relocateEntry, saveNote } from './files';

const MAX_BACKUPS = 10;
/** Cada guardado espera al disco: varios a la vez tardan mucho menos. */
const CONCURRENCY = 16;

export type MoveResult = Omit<EntryMove, 'listing'>;

/** `null` si no hay índice con el que saber qué enlaces cambiar. */
type Planner = (from: string, to: string) => Promise<MovePlan | null>;

interface ChangedNote {
  /** Ruta tras mover. */
  path: string;
  before: string;
  /** Huella con la que quedó. Si ya no coincide, la nota se ha editado después. */
  after: string;
}

interface LastMove {
  id: string;
  root: string;
  from: string;
  to: string;
  changed: ChangedNote[];
}

interface Change {
  /** Ruta antes de mover. */
  path: string;
  version: string;
  text: string;
}

export class EntryMover {
  readonly #backups: string;
  readonly #plan: Planner;
  #last: LastMove | null = null;

  /** `backups` está fuera de la bóveda: las copias no deben aparecer como notas. */
  constructor(backups: string, plan: Planner) {
    this.#backups = backups;
    this.#plan = plan;
  }

  async move(root: string, from: string, to: string): Promise<MoveResult> {
    const result = { path: to, updated: 0, skipped: [], kept: [], isIndexed: true, undoId: null };
    if (from === to) return result;
    const plan = await this.#plan(from, to);
    const { changed, skipped } = await this.#apply(root, from, to, plan?.rewrites ?? []);
    this.#last = { id: randomUUID(), root, from, to, changed };
    return {
      ...result,
      updated: changed.length,
      skipped: [...(plan?.skipped ?? []).map((path) => relocatePath(path, from, to)), ...skipped],
      isIndexed: plan !== null,
      undoId: changed.length > 0 ? this.#last.id : null,
    };
  }

  /**
   * Devuelve el elemento a su sitio y las notas a como estaban. En las que se han editado después
   * solo se cambian los enlaces, para no perder lo escrito.
   */
  async undo(root: string, id: string): Promise<{ from: string; result: MoveResult }> {
    const last = this.#last;
    if (last?.id !== id || last.root !== root) throw new GrafoError('undo-unavailable');
    const { from, to, changed } = last;
    const plan = await this.#plan(to, from);
    const kept: string[] = [];
    const changes = new Map((plan?.rewrites ?? []).map((change) => [change.path, change]));
    for (const { path, before, after } of changed) {
      const current = await readNote(root, path).catch(() => null);
      if (current?.version === after) changes.set(path, { path, version: after, text: before });
      else if (current !== null) kept.push(relocatePath(path, to, from));
    }
    const applied = await this.#apply(root, to, from, [...changes.values()]);
    this.#last = null;
    const pending = (plan?.skipped ?? []).filter((path) => !changes.has(path));
    const result = {
      path: from,
      updated: applied.changed.length,
      skipped: [...pending.map((path) => relocatePath(path, to, from)), ...applied.skipped],
      kept,
      isIndexed: plan !== null,
      undoId: null,
    };
    return { from: to, result };
  }

  /** Primero la copia, después el cambio de ruta y al final los enlaces. */
  async #apply(
    root: string,
    from: string,
    to: string,
    changes: readonly Change[],
  ): Promise<{ changed: ChangedNote[]; skipped: string[] }> {
    const changed: ChangedNote[] = [];
    const skipped: string[] = [];
    const saved: (Change & { before: string })[] = [];
    const backup = changes.length > 0 ? await this.#createBackup(root, from, to) : null;
    try {
      await forEach(changes, async (change) => {
        const current = await readNote(root, change.path).catch(() => null);
        if (backup === null || current?.version !== change.version) {
          skipped.push(relocatePath(change.path, from, to));
          return;
        }
        const file = join(backup, 'notes', ...change.path.split('/'));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, current.text, { encoding: 'utf8', flag: 'wx' });
        saved.push({ ...change, before: current.text });
      });
      await relocateEntry(root, from, to);
    } catch (error) {
      // No se ha cambiado nada en la bóveda: la copia sobra.
      if (backup !== null) await rm(backup, { recursive: true, force: true });
      throw error;
    }

    await forEach(saved, async ({ path: original, version, text, before }) => {
      const path = relocatePath(original, from, to);
      try {
        const result = await saveNote(root, path, text, version);
        if (result.status === 'saved') changed.push({ path, before, after: result.version });
        else skipped.push(path);
      } catch (error) {
        console.error('[move]', error);
        skipped.push(path);
      }
    });
    await this.#prune(root);
    return { changed, skipped };
  }

  #folderOf(root: string): string {
    return join(this.#backups, createHash('sha256').update(root).digest('hex'));
  }

  async #createBackup(root: string, from: string, to: string): Promise<string> {
    const date = new Date().toISOString();
    const name = `${date.replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
    const folder = join(this.#folderOf(root), name);
    await mkdir(folder, { recursive: true });
    const manifest = { vault: root, date, from, to };
    await writeFile(join(folder, 'move.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    return folder;
  }

  /** Conserva las copias más recientes. El nombre empieza por la fecha. */
  async #prune(root: string): Promise<void> {
    const folder = this.#folderOf(root);
    const names = (await readdir(folder).catch(() => [])).sort();
    for (const name of names.slice(0, -MAX_BACKUPS)) {
      await rm(join(folder, name), { recursive: true, force: true }).catch((error: unknown) => {
        console.error('[move]', error);
      });
    }
  }
}

async function forEach<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const work = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
}
