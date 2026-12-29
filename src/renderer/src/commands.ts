/** Todas las acciones de la aplicación. Los botones, los menús y los atajos pasan por aquí. */
import { messagesFor, type Messages } from '../../shared/i18n';
import { activeTab, canTravel, groupsOf } from '../../shared/layout';
import type { WindowAction } from '../../shared/ipc';
import { isInside, parentOf } from '../../shared/paths';
import { shortcutFrom, type KeyPress, type Shortcuts } from '../../shared/shortcuts';
import type { EntryKind } from '../../shared/types';
import { useAppStore, type AppState } from './store';

/** Elemento sobre el que actúa. Desde la paleta o con un atajo, la nota abierta. */
export interface Target {
  kind: EntryKind;
  /** Cadena vacía en la raíz. */
  path: string;
}

type OwnLabel = keyof Messages['commands'];
type SharedLabel =
  | 'new-note'
  | 'new-folder'
  | 'rename-entry'
  | 'trash-entry'
  | 'search'
  | 'rebuild-index'
  | 'close-vault'
  | 'open-vault'
  | 'create-vault'
  | 'set-attachments';
export type CommandId = OwnLabel | SharedLabel;

interface Command {
  /** `Mod` es ⌘ en macOS y Ctrl en los demás. */
  shortcut?: string | { mac: string; other: string };
  /** Su atajo no se puede cambiar. */
  isFixed?: boolean;
  /** Solo tiene sentido sobre una fila del árbol: no aparece en la paleta. */
  needsTarget?: boolean;
  isAvailable: (state: AppState) => boolean;
  run: (state: AppState, target: Target | null) => unknown;
}

const inVault = ({ vault }: AppState): boolean => vault !== null;
const withNote = ({ note }: AppState): boolean => note !== null;
/** Con una nota o un canvas. */
const withFile = ({ file }: AppState): boolean => file !== null;
const withTab = ({ layout }: AppState): boolean => activeTab(layout) !== null;
/** Con una nota en la que hay un cursor: en modo lectura no lo hay. */
const withCursor = ({ note, layout }: AppState): boolean =>
  note !== null && activeTab(layout)?.mode !== 'reading';
const inWelcome = ({ vault, busy }: AppState): boolean => vault === null && !busy;

const folderOf = (target: Target | null): string => {
  if (target === null) return '';
  return target.kind === 'folder' ? target.path : parentOf(target.path);
};
const pathOf = (state: AppState, target: Target | null): string | undefined =>
  target?.path ?? state.file?.path;

const undoIdOf = ({ notice }: AppState): string | null =>
  notice?.kind === 'links-updated' ? notice.move.undoId : null;

const inWindow = (action: WindowAction): Command => ({
  isAvailable: () => true,
  run: () => window.grafo.invoke('window:run', action),
});

/** El orden es el de la paleta. */
const COMMANDS: Record<CommandId, Command> = {
  'open-switcher': {
    shortcut: 'Mod+O',
    isAvailable: inVault,
    run: (state) => {
      state.openPalette('notes');
    },
  },
  search: {
    shortcut: 'Mod+Shift+F',
    isAvailable: inVault,
    run: (state) => {
      state.showSearch();
    },
  },
  'open-commands': {
    shortcut: 'Mod+P',
    isAvailable: () => true,
    run: (state) => {
      state.openPalette('commands');
    },
  },
  'open-graph': {
    shortcut: 'Mod+G',
    isAvailable: inVault,
    run: (state) => state.openGraph('global'),
  },
  'open-local-graph': {
    shortcut: 'Mod+Shift+G',
    isAvailable: inVault,
    run: (state) => state.openGraph('local'),
  },
  'open-daily': {
    shortcut: 'Mod+Shift+D',
    isAvailable: inVault,
    run: (state) => state.openDaily().then(state.focusNote),
  },
  'insert-template': {
    isAvailable: withCursor,
    run: (state) => {
      const { templateFolder } = state.organization;
      const hasTemplates = state.vault?.notes.some(({ path }) => isInside(path, templateFolder));
      // Sin carpeta elegida, o vacía, lo primero es decir dónde están.
      if (templateFolder === '' || !hasTemplates) state.configure(true);
      else state.openPalette('templates');
    },
  },
  'open-settings': {
    shortcut: 'Mod+,',
    isAvailable: () => true,
    run: (state) => {
      state.openSettings('appearance');
    },
  },
  'open-history': {
    isAvailable: inVault,
    run: (state, target) => {
      state.openHistory(pathOf(state, target) ?? null);
    },
  },
  // Fijo: es la salida si los estilos dejan la interfaz inservible.
  'toggle-css': {
    shortcut: 'Mod+Shift+U',
    isFixed: true,
    isAvailable: ({ settings }) => settings !== null && settings.css.trim() !== '',
    run: (state) => state.changePreferences({ isCssEnabled: !state.settings?.isCssEnabled }),
  },
  'configure-organization': {
    isAvailable: inVault,
    run: (state) => {
      state.configure(true);
    },
  },
  'add-property': {
    isAvailable: withNote,
    run: (state) => {
      state.requestProperty(messagesFor(state.settings?.language ?? 'es').newProperty);
    },
  },
  'show-tags': {
    isAvailable: inVault,
    run: (state) => {
      state.showSidebar('tags');
    },
  },
  'show-bookmarks': {
    isAvailable: inVault,
    run: (state) => {
      state.showSidebar('bookmarks');
    },
  },
  'toggle-bookmark': {
    isAvailable: withFile,
    run: (state, target) => {
      const path = pathOf(state, target);
      if (path === undefined) return;
      state.toggleBookmark({ kind: target?.kind === 'folder' ? 'folder' : 'note', path });
    },
  },
  'show-files': {
    isAvailable: inVault,
    run: (state) => {
      state.showFiles();
    },
  },
  'new-note': {
    shortcut: 'Mod+N',
    isAvailable: inVault,
    run: (state, target) => state.createEntry('note', folderOf(target)),
  },
  'new-canvas': {
    isAvailable: inVault,
    run: (state, target) => state.createEntry('canvas', folderOf(target)),
  },
  'new-folder': {
    isAvailable: inVault,
    run: (state, target) => state.createEntry('folder', folderOf(target)),
  },
  'rename-entry': {
    isAvailable: withFile,
    run: (state, target) => {
      const path = pathOf(state, target);
      if (path !== undefined) state.startRenaming(path);
    },
  },
  'move-entry': {
    isAvailable: withFile,
    run: (state, target) => {
      state.openPalette('move', pathOf(state, target));
    },
  },
  'trash-entry': {
    isAvailable: withFile,
    run: (state, target) => {
      const path = pathOf(state, target);
      return path === undefined ? undefined : state.trashEntry(path);
    },
  },
  'undo-move': {
    isAvailable: (state) => undoIdOf(state) !== null,
    run: (state) => {
      const id = undoIdOf(state);
      return id === null ? undefined : state.undoMove(id);
    },
  },
  'save-note': {
    shortcut: 'Mod+S',
    isAvailable: withFile,
    run: (state) => (state.file ? state.retrySave(state.file.path) : undefined),
  },
  'go-back': {
    shortcut: { mac: 'Mod+Alt+ArrowLeft', other: 'Alt+ArrowLeft' },
    isAvailable: ({ layout }) => canTravel(activeTab(layout), -1),
    run: (state) => state.travel(-1).then(state.focusNote),
  },
  'go-forward': {
    shortcut: { mac: 'Mod+Alt+ArrowRight', other: 'Alt+ArrowRight' },
    isAvailable: ({ layout }) => canTravel(activeTab(layout), 1),
    run: (state) => state.travel(1).then(state.focusNote),
  },
  'new-tab': { shortcut: 'Mod+T', isAvailable: inVault, run: (state) => state.newTab() },
  'close-tab': {
    shortcut: 'Mod+W',
    isAvailable: withTab,
    run: (state) => state.closeTab().then(state.focusNote),
  },
  'next-tab': {
    shortcut: { mac: 'Ctrl+Tab', other: 'Mod+Tab' },
    isAvailable: withTab,
    run: (state) => state.cycleTab(1).then(state.focusNote),
  },
  'previous-tab': {
    shortcut: { mac: 'Ctrl+Shift+Tab', other: 'Mod+Shift+Tab' },
    isAvailable: withTab,
    run: (state) => state.cycleTab(-1).then(state.focusNote),
  },
  'split-right': {
    isAvailable: withFile,
    run: (state) => state.split('right').then(state.focusNote),
  },
  'split-down': {
    isAvailable: withFile,
    run: (state) => state.split('bottom').then(state.focusNote),
  },
  'next-pane': {
    isAvailable: ({ layout }) => groupsOf(layout.root).length > 1,
    run: (state) => {
      state.nextPane();
      state.focusNote();
    },
  },
  'mode-source': { isAvailable: withNote, run: (state) => state.setEditorMode('source') },
  'mode-live': { isAvailable: withNote, run: (state) => state.setEditorMode('live') },
  'mode-reading': { isAvailable: withNote, run: (state) => state.setEditorMode('reading') },
  'toggle-links': {
    isAvailable: withNote,
    run: (state) => state.togglePanel('links'),
  },
  'toggle-outline': {
    isAvailable: withNote,
    run: (state) => state.togglePanel('outline'),
  },
  'set-attachments': {
    needsTarget: true,
    isAvailable: inVault,
    run: (state, target) => state.setAttachmentFolder(folderOf(target)),
  },
  'choose-attachments': {
    isAvailable: inVault,
    run: (state) => {
      state.openPalette('attachments');
    },
  },
  'rebuild-index': {
    isAvailable: (state) => inVault(state) && state.indexStatus?.state !== 'indexing',
    run: (state) => state.rebuildIndex(),
  },
  'open-vault': { isAvailable: inWelcome, run: (state) => state.pickVault() },
  'create-vault': { isAvailable: inWelcome, run: (state) => state.createVault() },
  'close-vault': { isAvailable: inVault, run: (state) => state.closeVault() },
  'zoom-in': inWindow('zoom-in'),
  'zoom-out': inWindow('zoom-out'),
  'zoom-reset': inWindow('zoom-reset'),
  'toggle-full-screen': inWindow('toggle-full-screen'),
  quit: inWindow('quit'),
  'language-es': {
    isAvailable: ({ settings }) => settings?.language !== 'es',
    run: (state) => state.setLanguage('es'),
  },
  'language-en': {
    isAvailable: ({ settings }) => settings?.language !== 'en',
    run: (state) => state.setLanguage('en'),
  },
};

export function labelOf(id: CommandId, messages: Messages): string {
  switch (id) {
    case 'new-note':
      return messages.newNote;
    case 'new-folder':
      return messages.newFolder;
    case 'rename-entry':
      return messages.rename;
    case 'trash-entry':
      return messages.moveToTrash;
    case 'search':
      return messages.search;
    case 'rebuild-index':
      return messages.rebuildIndex;
    case 'close-vault':
      return messages.closeVault;
    case 'open-vault':
      return messages.openVault;
    case 'create-vault':
      return messages.createVault;
    case 'set-attachments':
      return messages.useForAttachments;
    default:
      return messages.commands[id];
  }
}

export function isAvailable(id: CommandId, state: AppState): boolean {
  return COMMANDS[id].isAvailable(state);
}

/** Las que se pueden usar ahora desde la paleta. */
export function availableCommands(state: AppState): CommandId[] {
  return (Object.keys(COMMANDS) as CommandId[]).filter(
    (id) => id !== 'open-commands' && !COMMANDS[id].needsTarget && isAvailable(id, state),
  );
}

export function runCommand(id: CommandId, target: Target | null = null): void {
  const state = useAppStore.getState();
  // Sobre una fila no hace falta que haya una nota abierta.
  if (target === null && !isAvailable(id, state)) return;
  // Antes que nada: al cerrarse devuelve el foco, y la acción puede querer llevarlo a otro sitio.
  state.closePalette();
  void COMMANDS[id].run(state, target);
}

export const isMac = (): boolean => navigator.userAgent.includes('Mac');

/** Clic que pide una pestaña nueva: el del botón central o con ⌘, que es Ctrl fuera de macOS. */
export function wantsNewTab(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey'>): boolean {
  return event.button === 1 || (isMac() ? event.metaKey : event.ctrlKey);
}

/** Las que admiten otro atajo en los ajustes. */
export const CONFIGURABLE_COMMANDS = (Object.keys(COMMANDS) as CommandId[]).filter(
  (id) => !COMMANDS[id].needsTarget && !COMMANDS[id].isFixed,
);

export function shortcutFor(
  id: CommandId,
  onMac: boolean,
  shortcuts: Shortcuts = {},
): string | null {
  const { shortcut, isFixed } = COMMANDS[id];
  if (!isFixed && Object.hasOwn(shortcuts, id)) return shortcuts[id] ?? null;
  if (typeof shortcut !== 'object') return shortcut ?? null;
  return onMac ? shortcut.mac : shortcut.other;
}

const MAC_KEYS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
const KEY_NAMES: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', Tab: '⇥' };

export function shortcutOf(id: CommandId, messages: Messages): string | null {
  const { settings } = useAppStore.getState();
  return shortcutName(shortcutFor(id, isMac(), settings?.shortcuts), messages);
}

/** Como se escribe en los menús del sistema. */
export function shortcutName(shortcut: string | null, messages: Messages): string | null {
  const keys = shortcut?.split('+');
  const key = keys?.pop();
  if (keys === undefined || key === undefined) return null;
  if (isMac()) {
    // El orden de los menús de macOS.
    const modifiers = ['Ctrl', 'Alt', 'Shift', 'Mod'].filter((name) => keys.includes(name));
    return modifiers.map((name) => MAC_KEYS[name]).join('') + (KEY_NAMES[key] ?? key);
  }
  const names = keys.map((name) => ({ Mod: 'Ctrl', Shift: messages.shiftKey })[name] ?? name);
  return [...names, key === 'Tab' ? key : (KEY_NAMES[key] ?? key)].join('+');
}

export function commandFor(
  event: KeyPress,
  onMac: boolean,
  shortcuts: Shortcuts = {},
): CommandId | null {
  const pressed = shortcutFrom(event, onMac);
  if (pressed === null) return null;
  const ids = Object.keys(COMMANDS) as CommandId[];
  return ids.find((id) => shortcutFor(id, onMac, shortcuts) === pressed) ?? null;
}

let isPaused = false;

/** Mientras se elige un atajo, pulsarlo no debe ejecutar nada. */
export function pauseShortcuts(isRecording: boolean): void {
  isPaused = isRecording;
}

/** Devuelve la función que deja de escuchar. */
export function listenToShortcuts(): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (isPaused || event.isComposing) return;
    const id = commandFor(event, isMac(), useAppStore.getState().settings?.shortcuts);
    if (id === null) return;
    // Antes que el editor, que también usa algunas combinaciones.
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const { palette } = useAppStore.getState();
    const isSame =
      (id === 'open-switcher' && palette?.mode === 'notes') ||
      (id === 'open-commands' && palette?.mode === 'commands');
    if (isSame) useAppStore.getState().closePalette();
    else runCommand(id);
  };
  window.addEventListener('keydown', onKeyDown, true);
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
