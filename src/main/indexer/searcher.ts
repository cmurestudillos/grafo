import type { Worker } from 'node:worker_threads';
import { GrafoError } from '../../shared/errors';
import type { SearchResults } from '../../shared/types';
import createWorker from './searchWorker?nodeWorker';

const TIMEOUT_MS = 5_000;

export interface SearchRequest {
  file: string;
  text: string;
}

/** `null` si el índice no está disponible. */
export type SearchReply = SearchResults | null;

interface Running {
  resolve: (reply: SearchReply) => void;
  reject: (error: GrafoError) => void;
  timer: NodeJS.Timeout;
}

/** Solo interesa la última búsqueda: si la anterior sigue en marcha, se abandona. */
export class Searcher {
  #worker: Worker | null = null;
  #running: Running | null = null;

  async search(file: string, text: string): Promise<SearchReply> {
    if (this.#running) void this.stop();
    const worker = (this.#worker ??= this.#start());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#finish()?.reject(new GrafoError('search-too-slow'));
        void this.stop();
      }, TIMEOUT_MS);
      this.#running = { resolve, reject, timer };
      worker.postMessage({ file, text } satisfies SearchRequest);
    });
  }

  /** Arranca el hilo antes de que haga falta: la primera búsqueda no tiene que esperarlo. */
  prepare(): void {
    this.#worker ??= this.#start();
  }

  /** Cuando termina, el archivo del índice ya no está en uso. */
  async stop(): Promise<void> {
    const worker = this.#worker;
    this.#worker = null;
    this.#finish()?.resolve(null);
    await worker?.terminate();
  }

  #start(): Worker {
    const worker = createWorker({});
    worker.on('message', (reply: SearchReply) => {
      if (this.#worker === worker) this.#finish()?.resolve(reply);
    });
    worker.on('error', (error) => {
      console.error('[search]', error);
      if (this.#worker !== worker) return;
      this.#worker = null;
      this.#finish()?.resolve(null);
    });
    return worker;
  }

  #finish(): Running | null {
    const running = this.#running;
    this.#running = null;
    clearTimeout(running?.timer);
    return running;
  }
}
