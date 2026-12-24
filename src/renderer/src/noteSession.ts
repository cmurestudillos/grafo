import type { ErrorCode } from '../../shared/errors';
import type { IpcReply } from '../../shared/ipc';
import type { NoteContent, SaveResult } from '../../shared/types';

export const AUTOSAVE_DELAY_MS = 500;
export const RETRY_DELAY_MS = 5_000;

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';
export type ConflictChoice = 'mine' | 'disk' | 'copy';

export interface NoteState {
  path: string;
  /** Texto de la última carga desde el disco, no lo que se está escribiendo. */
  text: string;
  /** Aumenta con cada carga: indica al editor que debe sustituir su contenido. */
  revision: number;
  status: SaveStatus;
  /** Cambio externo que choca con lo que hay sin guardar. `disk` es `null` si se ha borrado. */
  conflict: { disk: NoteContent | null } | null;
}

export interface NoteDisk {
  read: (path: string) => Promise<IpcReply<NoteContent>>;
  save: (path: string, text: string, expected: string | null) => Promise<IpcReply<SaveResult>>;
  saveCopy: (path: string, text: string) => Promise<IpcReply<string>>;
}

export interface NoteEvents {
  onChange: (state: NoteState) => void;
  onError: (code: ErrorCode) => void;
  /** La nota ya no existe en el disco y no había nada sin guardar. */
  onGone: () => void;
  onCopySaved: (path: string) => void;
}

/**
 * Nota abierta: autoguardado y conflictos con el disco. Las operaciones van en cola, así que
 * un guardado nunca coincide con una recarga ni con un cambio de nombre.
 */
export class NoteSession {
  readonly #disk: NoteDisk;
  readonly #events: NoteEvents;
  #state: NoteState;
  #version: string | null;
  /** Obtiene el texto sin guardar. Es una función para no serializar la nota en cada tecla. */
  #pending: (() => string) | null = null;
  /** Último texto escrito desde la última carga, esté guardado o no. */
  #written: (() => string) | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #closed = false;

  constructor(path: string, content: NoteContent, disk: NoteDisk, events: NoteEvents) {
    this.#disk = disk;
    this.#events = events;
    this.#version = content.version;
    this.#state = { path, text: content.text, revision: 0, status: 'saved', conflict: null };
  }

  get state(): NoteState {
    return this.#state;
  }

  get hasUnsavedChanges(): boolean {
    return this.#pending !== null;
  }

  /** Lo que se ve ahora mismo en el editor. */
  get currentText(): string {
    return this.#written?.() ?? this.#state.text;
  }

  edit(snapshot: () => string): void {
    if (this.#closed) return;
    this.#written = snapshot;
    this.#pending = snapshot;
    if (this.#state.status === 'saved') this.#update({ status: 'dirty' });
    this.#schedule(AUTOSAVE_DELAY_MS);
  }

  /** Guarda ya. Devuelve `false` si queda algo sin guardar. */
  flush(): Promise<boolean> {
    return this.#enqueue(() => this.#save());
  }

  /** Compara con el disco tras un cambio externo: recarga la nota o declara el conflicto. */
  checkDisk(): Promise<void> {
    return this.#enqueue(async () => {
      const reply = await this.#disk.read(this.#state.path);
      if (this.#closed) return;
      if (!reply.ok && reply.code !== 'entry-not-found') {
        this.#events.onError(reply.code);
        return;
      }
      const disk = reply.ok ? reply.value : null;
      if ((disk?.version ?? null) === this.#version) {
        // El disco ha vuelto a la versión de partida: ya no hay nada que resolver.
        if (this.#state.conflict) {
          this.#update({ conflict: null, status: this.#pending ? 'dirty' : 'saved' });
          this.#schedule(AUTOSAVE_DELAY_MS);
        }
      } else if (this.#pending) {
        this.#update({ conflict: { disk }, status: 'dirty' });
      } else {
        this.#load(disk);
      }
    });
  }

  resolve(choice: ConflictChoice): Promise<void> {
    return this.#enqueue(async () => {
      const { conflict, path } = this.#state;
      if (!conflict) return;
      if (choice === 'mine') {
        // Acepta como punto de partida la versión que se ha mostrado, no otra posterior.
        this.#version = conflict.disk?.version ?? null;
        this.#update({ conflict: null });
        await this.#save();
        return;
      }
      if (choice === 'copy' && this.#pending) {
        const snapshot = this.#pending;
        const reply = await this.#disk.saveCopy(path, snapshot());
        if (!reply.ok) {
          this.#events.onError(reply.code);
          return;
        }
        this.#events.onCopySaved(reply.value);
        // Se ha escrito algo mientras se guardaba la copia: el conflicto sigue abierto.
        if (this.#pending !== snapshot) return;
      }
      this.#load(conflict.disk);
    });
  }

  /** Abandona lo que no se ha podido guardar y vuelve a lo que hay en el disco. */
  discard(): Promise<void> {
    return this.#enqueue(async () => {
      const reply = await this.#disk.read(this.#state.path);
      if (!reply.ok && reply.code !== 'entry-not-found') this.#events.onError(reply.code);
      this.#load(reply.ok ? reply.value : null);
    });
  }

  /**
   * Guarda y después ejecuta una operación que cambia la ruta de la nota. `operation` devuelve la
   * ruta nueva, o `null` si no ha cambiado. No se ejecuta si queda algo sin guardar.
   */
  relocate(operation: () => Promise<string | null>): Promise<void> {
    return this.#enqueue(async () => {
      if (!(await this.#save())) return;
      const path = await operation();
      if (path !== null && !this.#closed) this.#update({ path });
    });
  }

  /** Deja de guardar. Hay que llamar antes a `flush` para no perder lo pendiente. */
  close(): void {
    this.#closed = true;
    this.#pending = null;
    clearTimeout(this.#timer);
  }

  async #save(): Promise<boolean> {
    clearTimeout(this.#timer);
    // Lo escrito mientras se guarda queda pendiente: se repite hasta ponerse al día.
    while (this.#pending) {
      if (this.#state.conflict) return false;
      const snapshot = this.#pending;
      this.#update({ status: 'saving' });
      const reply = await this.#disk.save(this.#state.path, snapshot(), this.#version);
      if (this.#closed) return true;
      if (!reply.ok) {
        this.#update({ status: 'failed' });
        this.#schedule(RETRY_DELAY_MS);
        return false;
      }
      if (reply.value.status === 'conflict') {
        this.#update({ status: 'dirty', conflict: { disk: reply.value.disk } });
        return false;
      }
      this.#version = reply.value.version;
      if (this.#pending === snapshot) this.#pending = null;
    }
    clearTimeout(this.#timer);
    if (this.#state.status !== 'saved') this.#update({ status: 'saved' });
    return true;
  }

  #load(content: NoteContent | null): void {
    clearTimeout(this.#timer);
    this.#pending = null;
    if (content === null) {
      this.close();
      this.#events.onGone();
      return;
    }
    this.#version = content.version;
    this.#written = null;
    this.#update({
      text: content.text,
      revision: this.#state.revision + 1,
      status: 'saved',
      conflict: null,
    });
  }

  #schedule(delay: number): void {
    clearTimeout(this.#timer);
    if (this.#state.conflict) return;
    this.#timer = setTimeout(() => void this.flush(), delay);
  }

  #update(change: Partial<NoteState>): void {
    this.#state = { ...this.#state, ...change };
    this.#events.onChange(this.#state);
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
