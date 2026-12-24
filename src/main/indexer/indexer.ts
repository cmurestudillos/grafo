import { createHash } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import type { GraphData } from '../../shared/graph';
import type { LinkTarget } from '../../shared/links';
import type {
  IndexStatus,
  LinkParts,
  LinkSuggestion,
  MentionRef,
  Mentions,
  NoteAlias,
  NoteLinks,
  SearchResults,
  TagCount,
} from '../../shared/types';
import type { MovePlan } from './linkQueries';
import { Searcher } from './searcher';
import createWorker from './worker?nodeWorker';

export interface IndexWorkerData {
  root: string;
  /** Archivo SQLite. Fuera de la bóveda: sincronizarlo a medias lo dañaría. */
  file: string;
}

/** Lo que se le puede preguntar al índice. */
export interface IndexQueries {
  resolve: { args: [source: string, links: LinkTarget[]]; result: (string | null)[] };
  /** Como `resolve`, pero espera a que el índice esté al día con el disco. */
  locate: { args: [source: string, link: LinkTarget]; result: { path: string | null } };
  linksOf: { args: [path: string]; result: NoteLinks };
  mentionsOf: { args: [path: string]; result: Mentions };
  linkMention: { args: [path: string, mention: MentionRef]; result: string | null };
  aliases: { args: []; result: NoteAlias[] };
  graph: { args: []; result: GraphData };
  tags: { args: []; result: TagCount[] };
  attachments: { args: []; result: string[] };
  /** Texto que tenía cada nota la última vez que se leyó. */
  textsOf: { args: [paths: string[]]; result: Record<string, string> };
  suggest: { args: [source: string]; result: LinkSuggestion[] };
  partsOf: { args: [source: string, target: string]; result: LinkParts };
  /** También espera a que el índice esté al día. */
  planMove: { args: [from: string, to: string]; result: MovePlan };
}

type QueryName = keyof IndexQueries;
export type IndexQuery = {
  [Q in QueryName]: { type: 'query'; id: number; name: Q; args: IndexQueries[Q]['args'] };
}[QueryName];

export type IndexRequest =
  /** `scan` si se han creado, movido o borrado archivos; si no, basta con leer `paths`. */
  | { type: 'sync'; paths: string[]; scan: boolean }
  | { type: 'rebuild' }
  | IndexQuery
  | { type: 'close' };

export type IndexMessage =
  | { type: 'status'; status: IndexStatus }
  /** `value` es `null` si no se ha podido contestar. */
  | { type: 'answer'; id: number; value: unknown };

/** Mantiene al día el índice de la bóveda abierta, en un hilo aparte. */
export class Indexer {
  readonly #folder: string;
  readonly #onStatus: (status: IndexStatus) => void;
  #root: string | null = null;
  #worker: Worker | null = null;
  readonly #searcher = new Searcher();
  #lastQuery = 0;
  readonly #waiting = new Map<number, (value: unknown) => void>();

  constructor(folder: string, onStatus: (status: IndexStatus) => void) {
    this.#folder = folder;
    this.#onStatus = onStatus;
  }

  async open(root: string): Promise<void> {
    await this.close();
    this.#root = root;
    this.#start(root);
    this.#searcher.prepare();
  }

  sync(paths: string[], scan: boolean): void {
    this.#send({ type: 'sync', paths, scan });
  }

  /** `null` si el índice no puede contestar: no hay ninguno, está arrancando o ha fallado. */
  async ask<Q extends QueryName>(
    name: Q,
    ...args: IndexQueries[Q]['args']
  ): Promise<IndexQueries[Q]['result'] | null> {
    if (this.#worker === null) return null;
    const id = ++this.#lastQuery;
    const value = await new Promise<unknown>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#send({ type: 'query', id, name, args } as IndexQuery);
    });
    return value as IndexQueries[Q]['result'] | null;
  }

  /** `null` si el índice no está disponible o si ha empezado otra búsqueda. */
  async search(text: string): Promise<SearchResults | null> {
    if (this.#root === null) return null;
    return this.#searcher.search(join(this.#folder, indexName(this.#root)), text);
  }

  async rebuild(): Promise<void> {
    // Una búsqueda en marcha impediría borrar el archivo en Windows.
    await this.#searcher.stop();
    // Si el hilo se cayó, regenerar es la forma de recuperarlo.
    if (this.#worker === null && this.#root !== null) this.#start(this.#root);
    this.#send({ type: 'rebuild' });
  }

  async close(): Promise<void> {
    const worker = this.#worker;
    this.#root = null;
    this.#worker = null;
    this.#abandonQueries();
    await this.#searcher.stop();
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
    worker.on('message', (message: IndexMessage) => {
      if (this.#worker !== worker) return;
      if (message.type === 'status') {
        this.#onStatus(message.status);
        return;
      }
      this.#waiting.get(message.id)?.(message.value);
      this.#waiting.delete(message.id);
    });
    worker.on('error', (error) => {
      console.error('[index]', error);
      if (this.#worker !== worker) return;
      this.#worker = null;
      this.#abandonQueries();
      this.#onStatus({ state: 'failed' });
    });
  }

  /** El hilo ya no va a contestar. */
  #abandonQueries(): void {
    for (const resolve of this.#waiting.values()) resolve(null);
    this.#waiting.clear();
  }

  #send(request: IndexRequest): void {
    this.#worker?.postMessage(request);
  }
}

function indexName(root: string): string {
  return `${createHash('sha256').update(root).digest('hex')}.sqlite`;
}
