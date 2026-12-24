import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseGraphSettings, type GraphSettings } from '../shared/graph';
import { parseLayout, type Layout } from '../shared/layout';
import { parseOrganization, type Organization } from '../shared/organization';

/** Algo propio de cada bóveda, en un JSON fuera de ella. */
export class VaultStore<T> {
  readonly #folder: string;
  readonly #parse: (value: unknown) => T | null;
  #pendingWrite: Promise<void> = Promise.resolve();

  constructor(folder: string, parse: (value: unknown) => T | null) {
    this.#folder = folder;
    this.#parse = parse;
  }

  /** `null` si no hay nada guardado o está dañado. */
  async load(vault: string): Promise<T | null> {
    await this.#pendingWrite;
    try {
      return this.#parse(JSON.parse(await readFile(join(this.#folder, nameOf(vault)), 'utf8')));
    } catch {
      return null;
    }
  }

  save(vault: string, value: T): Promise<void> {
    // En cola: dos escrituras a la vez podrían dejar guardada la más antigua.
    const write = this.#pendingWrite.then(async () => {
      const file = join(this.#folder, nameOf(vault));
      await mkdir(this.#folder, { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(value), 'utf8');
      await rename(`${file}.tmp`, file);
    });
    this.#pendingWrite = write.catch(() => undefined);
    return write;
  }

  /** Borra lo de las bóvedas que ya no están en la lista de recientes. */
  async prune(vaults: readonly string[]): Promise<void> {
    await this.#pendingWrite;
    const kept = new Set(vaults.map(nameOf));
    for (const file of await readdir(this.#folder).catch(() => [])) {
      if (!/^[\da-f]{64}\.json/.test(file) || kept.has(file)) continue;
      await rm(join(this.#folder, file), { force: true }).catch((error: unknown) => {
        console.error('[vault-store]', error);
      });
    }
  }
}

export class LayoutStore extends VaultStore<Layout> {
  constructor(folder: string) {
    super(folder, parseLayout);
  }
}

export class GraphSettingsStore extends VaultStore<GraphSettings> {
  constructor(folder: string) {
    super(folder, parseGraphSettings);
  }
}

/** Los marcadores los ha creado el usuario: no se borran aunque la bóveda deje de ser reciente. */
export class OrganizationStore extends VaultStore<Organization> {
  constructor(folder: string) {
    super(folder, parseOrganization);
  }
}

function nameOf(vault: string): string {
  return `${createHash('sha256').update(vault).digest('hex')}.json`;
}
