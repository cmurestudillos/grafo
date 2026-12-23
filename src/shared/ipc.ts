import { GrafoError, type ErrorCode } from './errors';
import {
  LANGUAGES,
  type AppSettings,
  type EntryChange,
  type EntryKind,
  type IndexStatus,
  type Language,
  type NoteContent,
  type NoteListing,
  type OpenedVault,
  type SaveResult,
  type VaultChange,
} from './types';

/** Contrato entre renderer y main. Cada canal nuevo se declara aquí. */
export interface IpcContract {
  'settings:get': { args: []; result: AppSettings };
  'settings:set-language': { args: [language: Language]; result: AppSettings };
  /** `null` si el usuario cancela el diálogo. */
  'vault:pick': { args: []; result: OpenedVault | null };
  'vault:create': { args: []; result: OpenedVault | null };
  /** Solo acepta rutas que ya estén en la lista de recientes. */
  'vault:open-recent': { args: [path: string]; result: OpenedVault };
  'vault:forget-recent': { args: [path: string]; result: AppSettings };
  'vault:close': { args: []; result: null };
  'note:read': { args: [path: string]; result: NoteContent };
  /** Solo escribe si el disco sigue en `expected`; `null` significa que no debe existir. */
  'note:save': {
    args: [path: string, text: string, expected: string | null];
    result: SaveResult;
  };
  /** Guarda el texto en una nota nueva junto a la original y devuelve su ruta. */
  'note:save-copy': { args: [path: string, text: string]; result: string };
  /** Crea una nota o carpeta con un nombre libre dentro de `folder`. */
  'entry:create': { args: [kind: EntryKind, folder: string]; result: EntryChange };
  /** `name` va sin extensión: las notas conservan la suya. */
  'entry:rename': { args: [path: string, name: string]; result: EntryChange };
  'entry:move': { args: [path: string, folder: string]; result: EntryChange };
  /** Pide confirmación. `null` si el usuario cancela. */
  'entry:trash': { args: [path: string]; result: NoteListing | null };
  /** Borra el índice y lo vuelve a crear. El avance llega con `index:status`. */
  'index:rebuild': { args: []; result: null };
  /** Respuesta a `window:close-request`: si ya no queda nada sin guardar. */
  'window:close-reply': { args: [saved: boolean]; result: null };
}

/** Avisos de main al renderer. */
export interface IpcEvents {
  'vault:changed': VaultChange;
  'vault:watch-failed': null;
  'index:status': IndexStatus;
  /** La ventana espera a que el renderer guarde antes de cerrarse. */
  'window:close-request': null;
}

export type IpcEventName = keyof IpcEvents;
export const IPC_EVENTS: readonly IpcEventName[] = [
  'vault:changed',
  'vault:watch-failed',
  'index:status',
  'window:close-request',
];

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** Electron pierde las propiedades de los errores al cruzar el IPC: viajan como datos. */
export type IpcReply<T> = { ok: true; value: T } | { ok: false; code: ErrorCode };

export interface GrafoApi {
  invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcReply<IpcResult<C>>>;
  /** Devuelve la función que cancela la suscripción. */
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}

type Guard<T> = (value: unknown) => value is T;
type Guards<A extends unknown[]> = { [K in keyof A]: Guard<A[K]> };

const isPath: Guard<string> = (value): value is string =>
  typeof value === 'string' && value.length > 0 && !value.includes('\0');

const isText: Guard<string> = (value): value is string => typeof value === 'string';

/** Como `isPath`, pero admite la raíz de la bóveda, que es la cadena vacía. */
const isFolder: Guard<string> = (value): value is string => value === '' || isPath(value);

const isVersion: Guard<string | null> = (value): value is string | null =>
  value === null || typeof value === 'string';

const isEntryKind: Guard<EntryKind> = (value): value is EntryKind =>
  value === 'note' || value === 'folder';

const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === 'boolean';

export const isLanguage: Guard<Language> = (value): value is Language =>
  LANGUAGES.some((language) => language === value);

const ARGUMENT_GUARDS: { [C in IpcChannel]: Guards<IpcArgs<C>> } = {
  'settings:get': [],
  'settings:set-language': [isLanguage],
  'vault:pick': [],
  'vault:create': [],
  'vault:open-recent': [isPath],
  'vault:forget-recent': [isPath],
  'vault:close': [],
  'note:read': [isPath],
  'note:save': [isPath, isText, isVersion],
  'note:save-copy': [isPath, isText],
  'entry:create': [isEntryKind, isFolder],
  'entry:rename': [isPath, isPath],
  'entry:move': [isPath, isFolder],
  'entry:trash': [isPath],
  'index:rebuild': [],
  'window:close-reply': [isBoolean],
};

export function isIpcChannel(value: string): value is IpcChannel {
  return Object.hasOwn(ARGUMENT_GUARDS, value);
}

/** Comprueba en main lo que llega del renderer: los tipos no existen en ejecución. */
export function parseIpcArgs<C extends IpcChannel>(channel: C, args: unknown[]): IpcArgs<C> {
  const guards: readonly Guard<unknown>[] = ARGUMENT_GUARDS[channel];
  if (args.length !== guards.length || !guards.every((guard, index) => guard(args[index]))) {
    throw new GrafoError('invalid-request');
  }
  return args as IpcArgs<C>;
}
