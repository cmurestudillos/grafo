import { GrafoError } from '../../shared/errors';
import { NOTE_EXTENSION } from '../../shared/paths';
import type { NoteListing, VaultChange } from '../../shared/types';
import { listNotes } from './listNotes';
import { watchVault, type VaultChanges, type VaultWatcher } from './watcher';

/** Lo que la sesión necesita del índice. */
export interface SessionIndex {
  open: (root: string) => Promise<void>;
  sync: (paths: string[], scan: boolean) => void;
  close: () => Promise<void>;
}

interface Listeners {
  onChange: (change: VaultChange) => void;
  onWatchError: (error: unknown) => void;
}

/** La bóveda abierta. Ordena las operaciones de disco para que no se pisen entre ellas. */
export class VaultSession {
  readonly #listeners: Listeners;
  readonly #index: SessionIndex;
  #root: string | null = null;
  #watcher: VaultWatcher | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(listeners: Listeners, index: SessionIndex) {
    this.#listeners = listeners;
    this.#index = index;
  }

  open(root: string): Promise<NoteListing> {
    return this.#enqueue(async () => {
      const listing = await listNotes(root);
      await this.#stop();
      this.#root = root;
      const watcher = watchVault(
        root,
        (changes) => {
          this.#publish(root, changes);
        },
        this.#listeners.onWatchError,
      );
      this.#watcher = watcher;
      await this.#index.open(root);
      // Lo que cambie mientras el watcher arranca no genera ningún aviso.
      void watcher.ready.then(() => {
        if (this.#watcher !== watcher) return;
        this.#publish(root, { structure: true, changedNotes: [], attachments: true });
      });
      return listing;
    });
  }

  /** Para leer sin esperar a la cola, como hacen las imágenes. `null` si no hay bóveda abierta. */
  get root(): string | null {
    return this.#root;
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

  #publish(root: string, { structure, changedNotes, attachments }: VaultChanges): void {
    this.#enqueue(async () => {
      if (this.#root !== root) return;
      const notes = changedNotes.filter((path) => NOTE_EXTENSION.test(path));
      if (notes.length > 0 || structure || attachments) {
        this.#index.sync(notes, structure || attachments);
      }
      if (!structure && changedNotes.length === 0) return;
      const listing = structure ? await listNotes(root) : null;
      this.#listeners.onChange({ listing, changedNotes });
    }).catch(this.#listeners.onWatchError);
  }

  async #stop(): Promise<void> {
    const watcher = this.#watcher;
    this.#root = null;
    this.#watcher = null;
    await Promise.all([watcher?.close(), this.#index.close()]);
  }

  #enqueue<T>(operation: () => T | Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
