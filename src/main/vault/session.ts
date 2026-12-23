import { GrafoError } from '../../shared/errors';
import type { NoteListing, VaultChange } from '../../shared/types';
import { listNotes } from './listNotes';
import { watchVault, type VaultWatcher } from './watcher';

interface Listeners {
  onChange: (change: VaultChange) => void;
  onWatchError: (error: unknown) => void;
}

/** La bóveda abierta. Ordena las operaciones de disco para que no se pisen entre ellas. */
export class VaultSession {
  readonly #listeners: Listeners;
  #root: string | null = null;
  #watcher: VaultWatcher | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(listeners: Listeners) {
    this.#listeners = listeners;
  }

  open(root: string): Promise<NoteListing> {
    return this.#enqueue(async () => {
      const listing = await listNotes(root);
      await this.#stop();
      this.#root = root;
      this.#watcher = watchVault(
        root,
        ({ structure, changedNotes }) => {
          this.#publish(root, structure, changedNotes);
        },
        this.#listeners.onWatchError,
      );
      return listing;
    });
  }

  close(): Promise<void> {
    return this.#enqueue(() => this.#stop());
  }

  /** Ejecuta una operación sobre la bóveda abierta cuando terminen las anteriores. */
  run<T>(operation: (root: string) => Promise<T>): Promise<T> {
    return this.#enqueue(() => {
      if (this.#root === null) throw new GrafoError('invalid-request');
      return operation(this.#root);
    });
  }

  #publish(root: string, structure: boolean, changedNotes: string[]): void {
    this.#enqueue(async () => {
      if (this.#root !== root) return;
      const listing = structure ? await listNotes(root) : null;
      this.#listeners.onChange({ listing, changedNotes });
    }).catch(this.#listeners.onWatchError);
  }

  async #stop(): Promise<void> {
    const watcher = this.#watcher;
    this.#root = null;
    this.#watcher = null;
    await watcher?.close();
  }

  #enqueue<T>(operation: () => T | Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
