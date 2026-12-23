import { createHash } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import type { IndexStatus } from '../../shared/types';
import createWorker from './worker?nodeWorker';

export interface IndexWorkerData {
  root: string;
  /** Archivo SQLite. Fuera de la bóveda: sincronizarlo a medias lo dañaría. */
  file: string;
}

export type IndexRequest =
  /** `scan` si se han creado, movido o borrado archivos; si no, basta con leer `paths`. */
  { type: 'sync'; paths: string[]; scan: boolean } | { type: 'rebuild' } | { type: 'close' };

/** Mantiene al día el índice de la bóveda abierta, en un hilo aparte. */
export class Indexer {
  readonly #folder: string;
  readonly #onStatus: (status: IndexStatus) => void;
  #root: string | null = null;
  #worker: Worker | null = null;

  constructor(folder: string, onStatus: (status: IndexStatus) => void) {
    this.#folder = folder;
    this.#onStatus = onStatus;
  }

  async open(root: string): Promise<void> {
    await this.close();
    this.#root = root;
    this.#start(root);
  }

  sync(paths: string[], scan: boolean): void {
    this.#send({ type: 'sync', paths, scan });
  }

  rebuild(): void {
    // Si el hilo se cayó, regenerar es la forma de recuperarlo.
    if (this.#worker === null && this.#root !== null) this.#start(this.#root);
    this.#send({ type: 'rebuild' });
  }

  async close(): Promise<void> {
    const worker = this.#worker;
    this.#root = null;
    this.#worker = null;
    if (!worker) return;
    const exited = new Promise((resolve) => worker.once('exit', resolve));
    worker.postMessage({ type: 'close' } satisfies IndexRequest);
    await exited;
  }

  /** Borra los índices de las bóvedas que ya no están en la lista de recientes. */
  async prune(vaults: readonly string[]): Promise<void> {
    const kept = new Set(vaults.map(indexName));
    const files = await readdir(this.#folder).catch(() => []);
    for (const file of files) {
      const name = /^[\da-f]{64}\.sqlite/.exec(file)?.[0];
      if (name === undefined || kept.has(name)) continue;
      await rm(join(this.#folder, file), { force: true }).catch((error: unknown) => {
        console.error('[index]', error);
      });
    }
  }

  #start(root: string): void {
    const data: IndexWorkerData = { root, file: join(this.#folder, indexName(root)) };
    const worker = createWorker({ workerData: data });
    this.#worker = worker;
    worker.on('message', (status: IndexStatus) => {
      if (this.#worker === worker) this.#onStatus(status);
    });
    worker.on('error', (error) => {
      console.error('[index]', error);
      if (this.#worker !== worker) return;
      this.#worker = null;
      this.#onStatus({ state: 'failed' });
    });
  }

  #send(request: IndexRequest): void {
    this.#worker?.postMessage(request);
  }
}

function indexName(root: string): string {
  return `${createHash('sha256').update(root).digest('hex')}.sqlite`;
}
