import { GrafoError, type ErrorCode } from './errors';
import { LANGUAGES, type AppSettings, type Language, type OpenedVault } from './types';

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
}

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** Electron pierde las propiedades de los errores al cruzar el IPC: viajan como datos. */
export type IpcReply<T> = { ok: true; value: T } | { ok: false; code: ErrorCode };

export interface GrafoApi {
  invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcReply<IpcResult<C>>>;
}

type Guard<T> = (value: unknown) => value is T;
type Guards<A extends unknown[]> = { [K in keyof A]: Guard<A[K]> };

const isPath: Guard<string> = (value): value is string =>
  typeof value === 'string' && value.length > 0 && !value.includes('\0');

export const isLanguage: Guard<Language> = (value): value is Language =>
  LANGUAGES.some((language) => language === value);

const ARGUMENT_GUARDS: { [C in IpcChannel]: Guards<IpcArgs<C>> } = {
  'settings:get': [],
  'settings:set-language': [isLanguage],
  'vault:pick': [],
  'vault:create': [],
  'vault:open-recent': [isPath],
  'vault:forget-recent': [isPath],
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
