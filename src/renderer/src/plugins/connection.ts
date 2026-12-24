/** Conversación con el marco de un plugin. Nada de lo que llega de él es de fiar. */
import type { Permission, PluginInfo } from '../../../shared/plugins';

const PING_INTERVAL_MS = 3_000;
/** Avisos seguidos sin respuesta: está en un bucle. */
const MAX_MISSED_PINGS = 2;
const PROCESS_TIMEOUT_MS = 5_000;
const MAX_ITEMS = 50;
const MAX_NAME_LENGTH = 80;
const MAX_NOTICE_LENGTH = 300;

/** Algo que añade el plugin: un comando o una vista. */
export interface PluginItem {
  id: string;
  name: string;
}

/** Lo que pueden pedir los plugins con permiso para ello. */
export interface NoteAccess {
  list: () => string[];
  active: () => string | null;
  read: (path: string) => Promise<string>;
  write: (path: string, text: string, previous: string) => Promise<void>;
  create: (path: string, text: string) => Promise<void>;
}

export interface ConnectionEvents {
  onCommand: (item: PluginItem) => void;
  onView: (item: PluginItem) => void;
  onProcessor: () => void;
  onNotify: (text: string) => void;
  onError: (message: string) => void;
  /** Ha dejado de responder. */
  onStuck: () => void;
}

const REQUIRED: Record<keyof NoteAccess, Permission> = {
  list: 'notes:read',
  active: 'notes:read',
  read: 'notes:read',
  write: 'notes:write',
  create: 'notes:write',
};

const isMethod = (value: unknown): value is keyof NoteAccess =>
  typeof value === 'string' && Object.hasOwn(REQUIRED, value);

export class PluginConnection {
  readonly #plugin: Pick<PluginInfo, 'permissions'>;
  readonly #port: MessagePort;
  readonly #notes: NoteAccess;
  readonly #events: ConnectionEvents;
  readonly #processing = new Map<number, (html: string | null) => void>();
  readonly #commands = new Set<string>();
  readonly #views = new Set<string>();
  readonly #timer: ReturnType<typeof setInterval>;
  #lastProcess = 0;
  #missedPings = 0;

  constructor(
    plugin: Pick<PluginInfo, 'permissions'>,
    port: MessagePort,
    notes: NoteAccess,
    events: ConnectionEvents,
  ) {
    this.#plugin = plugin;
    this.#port = port;
    this.#notes = notes;
    this.#events = events;
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (typeof data === 'object' && data !== null) this.#receive(data as Record<string, unknown>);
    };
    this.#timer = setInterval(() => {
      if (this.#missedPings >= MAX_MISSED_PINGS) {
        this.close();
        events.onStuck();
        return;
      }
      this.#missedPings++;
      port.postMessage({ type: 'ping' });
    }, PING_INTERVAL_MS);
  }

  can(permission: Permission): boolean {
    return this.#plugin.permissions.includes(permission);
  }

  run(id: string): void {
    this.#port.postMessage({ type: 'run', id });
  }

  show(id: string): void {
    this.#port.postMessage({ type: 'show', id });
  }

  setTheme(css: string): void {
    this.#port.postMessage({ type: 'theme', css });
  }

  setActive(path: string | null): void {
    if (this.can('notes:read')) this.#port.postMessage({ type: 'active', path });
  }

  /** Devuelve el mismo HTML si el plugin no contesta a tiempo o no puede leer notas. */
  async process(html: string, path: string): Promise<string> {
    if (!this.can('notes:read')) return html;
    const id = ++this.#lastProcess;
    const result = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(resolve, PROCESS_TIMEOUT_MS, null);
      this.#processing.set(id, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      this.#port.postMessage({ type: 'process', id, html, path });
    });
    this.#processing.delete(id);
    return result ?? html;
  }

  close(): void {
    clearInterval(this.#timer);
    this.#port.close();
    for (const resolve of this.#processing.values()) resolve(null);
  }

  #receive(message: Record<string, unknown>): void {
    const { type } = message;
    switch (type) {
      case 'pong':
        this.#missedPings = 0;
        break;
      case 'command':
      case 'view': {
        const { id, name } = message;
        const known = type === 'command' ? this.#commands : this.#views;
        if (typeof id !== 'string' || typeof name !== 'string' || name.trim() === '') return;
        if (id.length > MAX_NAME_LENGTH || known.has(id) || known.size >= MAX_ITEMS) return;
        known.add(id);
        const item = { id, name: name.trim().slice(0, MAX_NAME_LENGTH) };
        if (type === 'command') this.#events.onCommand(item);
        else this.#events.onView(item);
        break;
      }
      case 'processor':
        // Recibe el contenido de las notas: hace falta poder leerlas.
        if (this.can('notes:read')) this.#events.onProcessor();
        else this.#events.onError('registerPostProcessor: notes:read');
        break;
      case 'processed':
        if (typeof message['html'] === 'string') {
          this.#processing.get(Number(message['id']))?.(message['html']);
        }
        break;
      case 'notify':
        if (typeof message['text'] === 'string') {
          this.#events.onNotify(message['text'].slice(0, MAX_NOTICE_LENGTH));
        }
        break;
      case 'error':
        if (typeof message['message'] === 'string') {
          this.#events.onError(message['message'].slice(0, MAX_NOTICE_LENGTH));
        }
        break;
      case 'request':
        void this.#answer(message);
    }
  }

  async #answer({ id, method, args }: Record<string, unknown>): Promise<void> {
    try {
      if (!isMethod(method) || !Array.isArray(args)) throw new Error('unknown-method');
      if (!this.can(REQUIRED[method])) throw new Error(`permission-denied: ${REQUIRED[method]}`);
      if (!args.every((arg) => typeof arg === 'string')) throw new TypeError('invalid-arguments');
      const [path, text, previous] = args as (string | undefined)[];
      this.#port.postMessage({
        type: 'answer',
        id,
        value: await this.#call(method, path, text, previous),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unexpected';
      this.#port.postMessage({ type: 'answer', id, error: message });
    }
  }

  #call(method: keyof NoteAccess, path?: string, text?: string, previous?: string): unknown {
    if (method === 'list' || method === 'active') return this.#notes[method]();
    if (path === undefined) throw new TypeError('invalid-arguments');
    if (method === 'read') return this.#notes.read(path);
    if (text === undefined) throw new TypeError('invalid-arguments');
    if (method === 'create') return this.#notes.create(path, text);
    // Sin el texto anterior no se sabe si se pisaría algo.
    if (previous === undefined) throw new TypeError('invalid-arguments');
    return this.#notes.write(path, text, previous);
  }
}
