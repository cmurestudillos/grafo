import { GrafoError, type ErrorCode } from './errors';
import { parseGraphSettings, type GraphData, type GraphSettings } from './graph';
import { parseLayout, type Layout } from './layout';
import type { LinkTarget } from './links';
import { isPluginId, type PluginInfo } from './plugins';
import { parsePreferencesChange, type Preferences } from './preferences';
import type { HistoryFile, Version } from './snapshots';
import { parseOrganization, type Organization } from './organization';
import {
  EDITOR_MODES,
  LANGUAGES,
  type AppSettings,
  type EditorMode,
  type EntryChange,
  type EntryKind,
  type EntryMove,
  type IndexStatus,
  type Language,
  type LinkParts,
  type LinkSuggestion,
  type MentionRef,
  type Mentions,
  type NoteAlias,
  type NoteContent,
  type NoteLinks,
  type NoteListing,
  type OpenedVault,
  type SaveResult,
  type SearchResults,
  type TagCount,
  type VaultChange,
} from './types';

/** Contrato entre renderer y main. Cada canal nuevo se declara aquí. */
export interface IpcContract {
  'settings:get': { args: []; result: AppSettings };
  'settings:set-language': { args: [language: Language]; result: AppSettings };
  'settings:set-editor-mode': { args: [mode: EditorMode]; result: AppSettings };
  'settings:set-links-panel': { args: [isOpen: boolean]; result: AppSettings };
  /** Tema, estilos, atajos y copias. */
  'settings:change': { args: [change: Partial<Preferences>]; result: AppSettings };
  /** `null` si el usuario cancela el diálogo. */
  'vault:pick': { args: []; result: OpenedVault | null };
  'vault:create': { args: []; result: OpenedVault | null };
  /** Solo acepta rutas que ya estén en la lista de recientes. */
  'vault:open-recent': { args: [path: string]; result: OpenedVault };
  'vault:forget-recent': { args: [path: string]; result: AppSettings };
  'vault:close': { args: []; result: null };
  /** Pestañas y paneles de la bóveda abierta. `null` si no hay nada guardado. */
  'layout:load': { args: []; result: Layout | null };
  'layout:save': { args: [layout: Layout]; result: null };
  /** `null` si la bóveda no tiene preferencias del grafo guardadas. */
  'graph:load-settings': { args: []; result: GraphSettings | null };
  'graph:save-settings': { args: [settings: GraphSettings]; result: null };
  'graph:data': { args: []; result: GraphData };
  /** Marcadores, notas diarias y plantillas. `null` si no hay nada guardado. */
  'organization:load': { args: []; result: Organization | null };
  'organization:save': { args: [organization: Organization]; result: null };
  /** Crea la nota con ese texto y las carpetas que falten. Si ya existe, no la cambia. */
  'note:create': { args: [path: string, text: string]; result: EntryChange };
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
  /** `name` va sin extensión: las notas conservan la suya. Actualiza los enlaces de la bóveda. */
  'entry:rename': { args: [path: string, name: string]; result: EntryMove };
  'entry:move': { args: [path: string, folder: string]; result: EntryMove };
  /** Deshace el último cambio de nombre o de sitio. No pisa lo que se haya editado después. */
  'entry:undo-move': { args: [id: string]; result: EntryMove };
  /** Pide confirmación. `null` si el usuario cancela. */
  'entry:trash': { args: [path: string]; result: NoteListing | null };
  /** Muestra un archivo en el explorador del sistema. No lo abre: podría ser un ejecutable. */
  'entry:reveal': { args: [path: string]; result: null };
  /** Destino de cada enlace escrito en `source`, en el mismo orden. `null` si está roto. */
  'link:resolve': { args: [source: string, links: LinkTarget[]]; result: (string | null)[] };
  /** Crea la nota a la que apunta un enlace roto. Si ya existe, devuelve su ruta. */
  'link:create': { args: [source: string, link: LinkTarget]; result: EntryChange };
  /** Archivos y aliases que se pueden enlazar desde `source`. */
  'link:suggest': { args: [source: string]; result: LinkSuggestion[] };
  'link:parts': { args: [source: string, target: string]; result: LinkParts };
  'links:of': { args: [path: string]; result: NoteLinks };
  /** Lee todas las notas: solo se pide si el usuario abre la sección. */
  'links:mentions': { args: [path: string]; result: Mentions };
  /** Convierte en enlace a `path` una mención de otra nota. */
  'links:link-mention': { args: [path: string, mention: MentionRef]; result: null };
  /** Guarda una imagen en la carpeta de adjuntos, sin sobrescribir, y devuelve su ruta. */
  'attachment:save': { args: [name: string, type: string, bytes: Uint8Array]; result: string };
  'attachment:set-folder': { args: [folder: string]; result: AppSettings };
  /** Abre una dirección web o de correo en la aplicación del sistema. */
  'web:open': { args: [url: string]; result: null };
  /** Descarga una imagen de internet y la devuelve como `data:`. Solo si el usuario lo pide. */
  'web:load-image': { args: [url: string]; result: string };
  /** Borra el índice y lo vuelve a crear. El avance llega con `index:status`. */
  'index:rebuild': { args: []; result: null };
  'index:aliases': { args: []; result: NoteAlias[] };
  'index:tags': { args: []; result: TagCount[] };
  /** Rutas de los archivos que no son notas. */
  'index:attachments': { args: []; result: string[] };
  /** La sintaxis está en `search/query.ts`. Empezar una búsqueda abandona la anterior. */
  'search:notes': { args: [text: string]; result: SearchResults };
  /** Archivos con versiones guardadas, también los borrados. */
  'history:files': { args: []; result: HistoryFile[] };
  'history:versions': { args: [path: string]; result: Version[] };
  'history:read': { args: [path: string, at: number]; result: string };
  /** Antes guarda el contenido actual como otra versión. */
  'history:restore': { args: [path: string, at: number]; result: EntryChange };
  'plugins:list': { args: []; result: PluginInfo[] };
  /** `hash` es el de lo que ha visto el usuario. Falla si el código ya es otro. */
  'plugins:enable': { args: [id: string, hash: string]; result: PluginInfo[] };
  'plugins:disable': { args: [id: string]; result: PluginInfo[] };
  /** Muestra la carpeta de los plugins. La crea si no existe. */
  'plugins:open-folder': { args: []; result: null };
  /** Respuesta a `window:close-request`: si ya no queda nada sin guardar. */
  'window:close-reply': { args: [saved: boolean]; result: null };
  'window:run': { args: [action: WindowAction]; result: null };
  /** Color `#rrggbb` de los botones de la ventana. También ajusta su altura al zoom. */
  'window:style-buttons': { args: [color: string]; result: null };
}

/** Lo que el menú propio pide a la ventana. */
export const WINDOW_ACTIONS = [
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'toggle-full-screen',
  'quit',
] as const;
export type WindowAction = (typeof WINDOW_ACTIONS)[number];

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
  value === 'note' || value === 'canvas' || value === 'folder';

const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === 'boolean';

export const isEditorMode: Guard<EditorMode> = (value): value is EditorMode =>
  EDITOR_MODES.some((mode) => mode === value);

const isBytes: Guard<Uint8Array> = (value): value is Uint8Array => value instanceof Uint8Array;

const isWebUrl: Guard<string> = (value): value is string =>
  typeof value === 'string' && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);

const isOpenableUrl: Guard<string> = (value): value is string =>
  isWebUrl(value) || (typeof value === 'string' && /^mailto:/i.test(value) && URL.canParse(value));

const isLinkTarget: Guard<LinkTarget> = (value): value is LinkTarget =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  (value.kind === 'wikilink' || value.kind === 'markdown') &&
  'target' in value &&
  typeof value.target === 'string';

const isLinkTargets: Guard<LinkTarget[]> = (value): value is LinkTarget[] =>
  Array.isArray(value) && value.every(isLinkTarget);

const isPosition: Guard<number> = (value): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

const isMentionRef: Guard<MentionRef> = (value): value is MentionRef =>
  typeof value === 'object' &&
  value !== null &&
  'path' in value &&
  isPath(value.path) &&
  'version' in value &&
  typeof value.version === 'string' &&
  'start' in value &&
  isPosition(value.start) &&
  'end' in value &&
  isPosition(value.end);

const isLayout: Guard<Layout> = (value): value is Layout => parseLayout(value) !== null;

const isGraphSettings: Guard<GraphSettings> = (value): value is GraphSettings =>
  parseGraphSettings(value) !== null;

const isOrganization: Guard<Organization> = (value): value is Organization =>
  parseOrganization(value) !== null;

const isPreferencesChange: Guard<Partial<Preferences>> = (value): value is Partial<Preferences> =>
  parsePreferencesChange(value) !== null;

const isWindowAction: Guard<WindowAction> = (value): value is WindowAction =>
  WINDOW_ACTIONS.some((action) => action === value);

const isHexColor: Guard<string> = (value): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/.test(value);

export const isLanguage: Guard<Language> = (value): value is Language =>
  LANGUAGES.some((language) => language === value);

const ARGUMENT_GUARDS: { [C in IpcChannel]: Guards<IpcArgs<C>> } = {
  'settings:get': [],
  'settings:set-language': [isLanguage],
  'settings:set-editor-mode': [isEditorMode],
  'settings:set-links-panel': [isBoolean],
  'settings:change': [isPreferencesChange],
  'vault:pick': [],
  'vault:create': [],
  'vault:open-recent': [isPath],
  'vault:forget-recent': [isPath],
  'vault:close': [],
  'layout:load': [],
  'layout:save': [isLayout],
  'graph:load-settings': [],
  'graph:save-settings': [isGraphSettings],
  'graph:data': [],
  'organization:load': [],
  'organization:save': [isOrganization],
  'note:create': [isPath, isText],
  'note:read': [isPath],
  'note:save': [isPath, isText, isVersion],
  'note:save-copy': [isPath, isText],
  'entry:create': [isEntryKind, isFolder],
  'entry:rename': [isPath, isPath],
  'entry:move': [isPath, isFolder],
  'entry:undo-move': [isText],
  'entry:trash': [isPath],
  'entry:reveal': [isPath],
  'link:resolve': [isPath, isLinkTargets],
  'link:create': [isPath, isLinkTarget],
  'link:suggest': [isPath],
  'link:parts': [isPath, isText],
  'links:of': [isPath],
  'links:mentions': [isPath],
  'links:link-mention': [isPath, isMentionRef],
  'attachment:save': [isText, isText, isBytes],
  'attachment:set-folder': [isFolder],
  'web:open': [isOpenableUrl],
  'web:load-image': [isWebUrl],
  'index:rebuild': [],
  'index:aliases': [],
  'index:tags': [],
  'index:attachments': [],
  'search:notes': [isText],
  'history:files': [],
  'history:versions': [isPath],
  'history:read': [isPath, isPosition],
  'history:restore': [isPath, isPosition],
  'plugins:list': [],
  'plugins:enable': [isPluginId, isText],
  'plugins:disable': [isPluginId],
  'plugins:open-folder': [],
  'window:close-reply': [isBoolean],
  'window:run': [isWindowAction],
  'window:style-buttons': [isHexColor],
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
