import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { GrafoError } from '../shared/errors';
import { messagesFor } from '../shared/i18n';
import {
  parseIpcArgs,
  type IpcArgs,
  type IpcChannel,
  type IpcEventName,
  type IpcEvents,
  type IpcReply,
  type IpcResult,
} from '../shared/ipc';
import { baseNameOf, noteNameOf } from '../shared/paths';
import type { EntryChange, OpenedVault, VaultChange } from '../shared/types';
import { Indexer } from './indexer/indexer';
import { vaultName, type SettingsStore } from './settings';
import { createVaultFolder } from './vault/createVault';
import {
  createEntry,
  isFolder,
  moveEntry,
  readNote,
  renameEntry,
  resolveEntry,
  saveCopy,
  saveNote,
} from './vault/files';
import { listNotes } from './vault/listNotes';
import { VaultSession } from './vault/session';
import { replyToCloseRequest } from './window';

type Handlers = {
  [C in IpcChannel]: (
    window: BrowserWindow,
    ...args: IpcArgs<C>
  ) => IpcResult<C> | Promise<IpcResult<C>>;
};

export function registerIpc(settings: SettingsStore, indexFolder: string): VaultSession {
  const indexer = new Indexer(indexFolder, (status) => {
    broadcast('index:status', status);
  });
  const pruneIndexes = (): Promise<void> =>
    indexer.prune(settings.current.recentVaults.map(({ path }) => path));
  void pruneIndexes();

  const listeners = {
    onChange: (change: VaultChange) => {
      broadcast('vault:changed', change);
    },
    onWatchError: (error: unknown) => {
      console.error('[vault]', error);
      broadcast('vault:watch-failed', null);
    },
  };
  const session = new VaultSession(listeners, indexer);

  const openVault = async (path: string): Promise<OpenedVault> => {
    const listing = await session.open(path);
    await settings.rememberVault(path);
    return { path, name: vaultName(path), ...listing };
  };

  /** Devuelve ya el listado nuevo: el del watcher tarda un poco más. */
  const change = (operation: (root: string) => Promise<string>): Promise<EntryChange> =>
    session.run(async (root) => {
      const path = await operation(root);
      indexer.sync([], true);
      return { path, listing: await listNotes(root) };
    });

  const handlers: Handlers = {
    'settings:get': () => settings.current,
    'settings:set-language': (_window, language) => settings.setLanguage(language),
    'vault:pick': async (window) => {
      const { filePaths } = await dialog.showOpenDialog(window, {
        title: messagesFor(settings.current.language).dialogPick,
        properties: ['openDirectory'],
      });
      const path = filePaths[0];
      return path === undefined ? null : openVault(path);
    },
    'vault:create': async (window) => {
      const messages = messagesFor(settings.current.language);
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        title: messages.dialogCreate,
        buttonLabel: messages.dialogCreate,
        defaultPath: messages.dialogNewName,
        properties: ['createDirectory'],
      });
      if (canceled || filePath === '') return null;
      await createVaultFolder(filePath);
      return openVault(filePath);
    },
    'vault:open-recent': (_window, path) => {
      // El renderer no puede pedir la lectura de una carpeta cualquiera.
      if (!settings.isRecent(path)) throw new GrafoError('invalid-request');
      return openVault(path);
    },
    'vault:forget-recent': async (_window, path) => {
      const updated = await settings.forgetVault(path);
      await pruneIndexes();
      return updated;
    },
    'vault:close': async () => {
      await session.close();
      return null;
    },
    'note:read': (_window, path) => session.run((root) => readNote(root, path)),
    'note:save': (_window, path, text, expected) =>
      session.run(async (root) => {
        const result = await saveNote(root, path, text, expected);
        if (result.status === 'saved') indexer.sync([path], false);
        return result;
      }),
    'note:save-copy': (_window, path, text) => {
      const { copySuffix } = messagesFor(settings.current.language);
      return session.run(async (root) => {
        const copy = await saveCopy(root, path, text, copySuffix);
        indexer.sync([copy], true);
        return copy;
      });
    },
    'entry:create': (_window, kind, folder) => {
      const messages = messagesFor(settings.current.language);
      const name = kind === 'note' ? messages.untitledNote : messages.untitledFolder;
      return change((root) => createEntry(root, kind, folder, name));
    },
    'entry:rename': (_window, path, name) => change((root) => renameEntry(root, path, name)),
    'entry:move': (_window, path, folder) => change((root) => moveEntry(root, path, folder)),
    'entry:trash': (window, path) =>
      session.run(async (root) => {
        const absolute = await resolveEntry(root, path);
        const folder = await isFolder(absolute);
        const messages = messagesFor(settings.current.language);
        const { response } = await dialog.showMessageBox(window, {
          type: 'warning',
          message: messages.dialogTrash(folder ? baseNameOf(path) : noteNameOf(path)),
          detail: folder ? messages.dialogTrashFolder : messages.dialogTrashNote,
          buttons: [messages.moveToTrash, messages.cancel],
          defaultId: 0,
          cancelId: 1,
        });
        if (response !== 0) return null;
        try {
          await shell.trashItem(absolute);
        } catch (error) {
          throw new GrafoError('trash-failed', { cause: error });
        }
        indexer.sync([], true);
        return listNotes(root);
      }),
    'index:rebuild': () =>
      session.run(() => {
        indexer.rebuild();
        return Promise.resolve(null);
      }),
    'window:close-reply': (window, saved) => {
      replyToCloseRequest(window, saved);
      return null;
    },
  };

  for (const channel of Object.keys(handlers) as IpcChannel[]) {
    handle(channel, handlers[channel]);
  }
  return session;
}

function broadcast<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(event, payload);
}

function handle<C extends IpcChannel>(channel: C, handler: Handlers[C]): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<IpcReply<IpcResult<C>>> => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!(window instanceof BrowserWindow) || event.senderFrame !== event.sender.mainFrame) {
        throw new GrafoError('invalid-request');
      }
      return { ok: true, value: await handler(window, ...parseIpcArgs(channel, args)) };
    } catch (error) {
      if (error instanceof GrafoError) return { ok: false, code: error.code };
      console.error(`[ipc] ${channel}`, error);
      return { ok: false, code: 'unexpected' };
    }
  });
}
