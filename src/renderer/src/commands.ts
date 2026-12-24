/** Todas las acciones de la aplicación. Los botones, los menús y los atajos pasan por aquí. */
import type { Messages } from '../../shared/i18n';
import { parentOf } from '../../shared/paths';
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
  shortcut?: string;
  /** Solo tiene sentido sobre una fila del árbol: no aparece en la paleta. */
  needsTarget?: boolean;
  isAvailable: (state: AppState) => boolean;
  run: (state: AppState, target: Target | null) => unknown;
}

const inVault = ({ vault }: AppState): boolean => vault !== null;
const withNote = ({ note }: AppState): boolean => note !== null;
const inWelcome = ({ vault, busy }: AppState): boolean => vault === null && !busy;

const folderOf = (target: Target | null): string => {
  if (target === null) return '';
  return target.kind === 'folder' ? target.path : parentOf(target.path);
};
const pathOf = (state: AppState, target: Target | null): string | undefined =>
  target?.path ?? state.note?.path;

const undoIdOf = ({ notice }: AppState): string | null =>
  notice?.kind === 'links-updated' ? notice.move.undoId : null;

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
  'new-folder': {
    isAvailable: inVault,
    run: (state, target) => state.createEntry('folder', folderOf(target)),
  },
  'rename-entry': {
    isAvailable: withNote,
    run: (state, target) => {
      const path = pathOf(state, target);
      if (path !== undefined) state.startRenaming(path);
    },
  },
  'move-entry': {
    isAvailable: withNote,
    run: (state, target) => {
      state.openPalette('move', pathOf(state, target));
    },
  },
  'trash-entry': {
    isAvailable: withNote,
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
    isAvailable: withNote,
    run: (state) => state.retrySave(),
  },
  'mode-source': { isAvailable: withNote, run: (state) => state.setEditorMode('source') },
  'mode-live': { isAvailable: withNote, run: (state) => state.setEditorMode('live') },
  'mode-reading': { isAvailable: withNote, run: (state) => state.setEditorMode('reading') },
  'toggle-links': {
    isAvailable: withNote,
    run: (state) => state.setLinksPanel(!state.settings?.linksPanel),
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

const isMac = (): boolean => navigator.userAgent.includes('Mac');

export function shortcutOf(id: CommandId, messages: Messages): string | null {
  const { shortcut } = COMMANDS[id];
  if (shortcut === undefined) return null;
  return isMac()
    ? shortcut.replace('Mod+Shift+', '⇧⌘').replace('Mod+', '⌘')
    : shortcut.replace('Mod', 'Ctrl').replace('Shift', messages.shiftKey);
}

export type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

export function commandFor(event: KeyPress, onMac: boolean): CommandId | null {
  const { key, ctrlKey, metaKey, shiftKey, altKey } = event;
  const [isMod, isOther] = onMac ? [metaKey, ctrlKey] : [ctrlKey, metaKey];
  if (!isMod || isOther || altKey) return null;
  const pressed = `Mod+${shiftKey ? 'Shift+' : ''}${key.toUpperCase()}`;
  const ids = Object.keys(COMMANDS) as CommandId[];
  return ids.find((id) => COMMANDS[id].shortcut === pressed) ?? null;
}

/** Devuelve la función que deja de escuchar. */
export function listenToShortcuts(): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    const id = commandFor(event, isMac());
    if (id === null || event.isComposing) return;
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
