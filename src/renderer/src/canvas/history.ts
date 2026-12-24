/** Canvas abierto, con lo que se puede deshacer. Lo comparten todos los paneles que lo muestran. */
import {
  parseCanvas,
  serializeCanvas,
  type CanvasData,
  type CanvasDocument,
} from '../../../shared/canvas';

const MAX_STEPS = 200;
/** Al volver a uno de los últimos se puede seguir deshaciendo, como en las notas. */
const MAX_KEPT = 20;

export interface CanvasState {
  /** `null` si el archivo no es un canvas válido: solo se puede mirar. */
  document: CanvasDocument | null;
  canUndo: boolean;
  canRedo: boolean;
}

export class CanvasHistory {
  #state: CanvasState = { document: null, canUndo: false, canRedo: false };
  /** Texto del que ha salido `document`, si no se ha cambiado después. */
  #source: string;
  #past: CanvasData[] = [];
  #future: CanvasData[] = [];
  /** Los cambios seguidos con la misma clave, como escribir, se deshacen de una vez. */
  #lastKey: string | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(source: string) {
    this.#source = source;
    this.#state.document = parseCanvas(source);
  }

  get state(): CanvasState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Pone el texto del disco si no es el que ya se ve. No se puede deshacer. */
  load(source: string): void {
    if (source === this.#source) return;
    const { document } = this.#state;
    if (document !== null && serializeCanvas(document) === source) {
      this.#source = source;
      return;
    }
    this.#source = source;
    this.#past = [];
    this.#future = [];
    this.#publish(parseCanvas(source));
  }

  /** Devuelve si ha cambiado algo. */
  change(update: (data: CanvasData) => CanvasData, key: string | null = null): boolean {
    const { document } = this.#state;
    if (document === null) return false;
    const data = update(document.data);
    if (data === document.data) return false;
    if (key === null || key !== this.#lastKey) {
      this.#past = [...this.#past, document.data].slice(-MAX_STEPS);
    }
    this.#lastKey = key;
    this.#future = [];
    this.#publish({ ...document, data });
    return true;
  }

  undo(): boolean {
    return this.#travel(this.#past, this.#future);
  }

  redo(): boolean {
    return this.#travel(this.#future, this.#past);
  }

  /** Lo siguiente se deshará por separado. */
  endStep(): void {
    this.#lastKey = null;
  }

  #travel(from: CanvasData[], to: CanvasData[]): boolean {
    const { document } = this.#state;
    const data = document === null ? undefined : from.pop();
    if (document === null || data === undefined) return false;
    to.push(document.data);
    this.#lastKey = null;
    this.#publish({ ...document, data });
    return true;
  }

  #publish(document: CanvasDocument | null): void {
    const canUndo = this.#past.length > 0;
    this.#state = { document, canUndo, canRedo: this.#future.length > 0 };
    for (const listener of this.#listeners) listener();
  }
}

const kept = new Map<string, CanvasHistory>();

/** El de ese canvas, si se ha visto hace poco. `key` incluye la bóveda. */
export function historyOf(key: string, source: string): CanvasHistory {
  const history = kept.get(key) ?? new CanvasHistory(source);
  history.load(source);
  kept.delete(key);
  kept.set(key, history);
  const [oldest] = kept.keys();
  if (kept.size > MAX_KEPT && oldest !== undefined) kept.delete(oldest);
  return history;
}
