import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseLayout, type Layout } from '../shared/layout';

/** Disposición de cada bóveda, en un JSON fuera de ella. */
export class LayoutStore {
  readonly #folder: string;
  #pendingWrite: Promise<void> = Promise.resolve();

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** `null` si no hay ninguna guardada o está dañada. */
  async load(vault: string): Promise<Layout | null> {
    await this.#pendingWrite;
    try {
      return parseLayout(JSON.parse(await readFile(join(this.#folder, nameOf(vault)), 'utf8')));
    } catch {
      return null;
    }
  }

  save(vault: string, layout: Layout): Promise<void> {
    // En cola: dos escrituras a la vez podrían dejar guardada la más antigua.
    const write = this.#pendingWrite.then(async () => {
      const file = join(this.#folder, nameOf(vault));
      await mkdir(this.#folder, { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(layout), 'utf8');
      await rename(`${file}.tmp`, file);
    });
    this.#pendingWrite = write.catch(() => undefined);
    return write;
  }

  /** Borra las de las bóvedas que ya no están en la lista de recientes. */
  async prune(vaults: readonly string[]): Promise<void> {
    await this.#pendingWrite;
    const kept = new Set(vaults.map(nameOf));
    for (const file of await readdir(this.#folder).catch(() => [])) {
      if (!/^[\da-f]{64}\.json/.test(file) || kept.has(file)) continue;
      await rm(join(this.#folder, file), { force: true }).catch((error: unknown) => {
        console.error('[layout]', error);
      });
    }
  }
}

function nameOf(vault: string): string {
  return `${createHash('sha256').update(vault).digest('hex')}.json`;
}
