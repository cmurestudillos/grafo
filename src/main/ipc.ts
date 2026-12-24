import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { GrafoError } from '../shared/errors';
import { messagesFor } from '../shared/i18n';
import { attachmentName, imageExtensionOf } from '../shared/images';
import {
  parseIpcArgs,
  type IpcArgs,
  type IpcChannel,
  type IpcEventName,
  type IpcEvents,
  type IpcReply,
  type IpcResult,
} from '../shared/ipc';
import { newNotePath } from '../shared/links';
import { baseNameOf, NOTE_EXTENSION, noteNameOf } from '../shared/paths';
import type { EntryChange, EntryMove, OpenedVault, VaultChange } from '../shared/types';
import { loadWebImage } from './images';
import { Indexer } from './indexer/indexer';
import { GraphSettingsStore, LayoutStore, OrganizationStore } from './layouts';
import { installMenu } from './menu';
import { vaultName, type SettingsStore } from './settings';
import { createVaultFolder } from './vault/createVault';
import {
  createEntry,
  createNoteAt,
  isFolder,
  movedPath,
  readNote,
  renamedPath,
  resolveEntry,
  saveAttachment,
  saveCopy,
  saveNote,
} from './vault/files';
import { listNotes } from './vault/listNotes';
import { EntryMover, type MoveResult } from './vault/moveEntry';
import { VaultSession } from './vault/session';
import { markAsListening, replyToCloseRequest } from './window';

type Handlers = {
  [C in IpcChannel]: (
    window: BrowserWindow,
    ...args: IpcArgs<C>
  ) => IpcResult<C> | Promise<IpcResult<C>>;
};

export function registerIpc(
  settings: SettingsStore,
  indexFolder: string,
  backupFolder: string,
  layoutFolder: string,
  graphFolder: string,
  organizationFolder: string,
): VaultSession {
  const indexer = new Indexer(indexFolder, (status) => {
    broadcast('index:status', status);
  });
  const layouts = new LayoutStore(layoutFolder);
  const graphs = new GraphSettingsStore(graphFolder);
  const organizations = new OrganizationStore(organizationFolder);
  const forgetOldVaults = async (): Promise<void> => {
    const vaults = settings.current.recentVaults.map(({ path }) => path);
    await Promise.all([indexer.prune(vaults), layouts.prune(vaults), graphs.prune(vaults)]);
  };
  void forgetOldVaults();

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

  const mover = new EntryMover(backupFolder, (from, to) => indexer.ask('planMove', from, to));

  /** `from` es la ruta que tenía el elemento antes de `operation`. */
  const relocate = (
    operation: (root: string) => Promise<{ from: string; result: MoveResult }>,
  ): Promise<EntryMove> =>
    session.run(async (root) => {
      const { from, result } = await operation(root);
      indexer.sync([], true);
      await settings.relocateAttachments(root, from, result.path);
      return { ...result, listing: await listNotes(root) };
    });

  const handlers: Handlers = {
    'settings:get': (window) => {
      // Es lo primero que pide la interfaz, a la vez que empieza a escuchar los avisos.
      markAsListening(window);
      return settings.current;
    },
    'settings:set-language': (_window, language) => {
      installMenu(messagesFor(language));
      return settings.setLanguage(language);
    },
    'settings:set-editor-mode': (_window, mode) => settings.setEditorMode(mode),
    'settings:set-links-panel': (_window, isOpen) => settings.setLinksPanel(isOpen),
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
      await forgetOldVaults();
      return updated;
    },
    'vault:close': async () => {
      await session.close();
      return null;
    },
    'layout:load': () => session.run((root) => layouts.load(root)),
    'layout:save': (_window, layout) =>
      session.run(async (root) => {
        await layouts.save(root, layout);
        return null;
      }),
    'graph:load-settings': () => session.run((root) => graphs.load(root)),
    'graph:save-settings': (_window, preferences) =>
      session.run(async (root) => {
        await graphs.save(root, preferences);
        return null;
      }),
    'graph:data': async () => {
      const graph = await indexer.ask('graph');
      if (graph === null) throw new GrafoError('index-not-ready');
      return graph;
    },
    'organization:load': () => session.run((root) => organizations.load(root)),
    'organization:save': (_window, organization) =>
      session.run(async (root) => {
        await organizations.save(root, organization);
        return null;
      }),
    'note:create': (_window, path, text) =>
      change(async (root) => {
        try {
          await createNoteAt(root, path, text);
        } catch (error) {
          // La nota ya estaba: se deja como está y se abre.
          if (!(error instanceof GrafoError) || error.code !== 'entry-already-exists') throw error;
        }
        return path;
      }),
    'note:read': (_window, path) => session.run((root) => readNote(root, path)),
    'note:save': (_window, path, text, expected) =>
      session.run(async (root) => {
        const result = await saveNote(root, path, text, expected);
        // El índice solo lee las notas: de un canvas le basta con saber que existe.
        if (result.status === 'saved' && NOTE_EXTENSION.test(path)) indexer.sync([path], false);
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
      const name = {
        note: messages.untitledNote,
        canvas: messages.untitledCanvas,
        folder: messages.untitledFolder,
      }[kind];
      return change((root) => createEntry(root, kind, folder, name));
    },
    'entry:rename': (_window, path, name) =>
      relocate(async (root) => ({
        from: path,
        result: await mover.move(root, path, await renamedPath(root, path, name)),
      })),
    'entry:move': (_window, path, folder) =>
      relocate(async (root) => ({
        from: path,
        result: await mover.move(root, path, await movedPath(root, path, folder)),
      })),
    'entry:undo-move': (_window, id) => relocate((root) => mover.undo(root, id)),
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
    'entry:reveal': (_window, path) =>
      session.run(async (root) => {
        shell.showItemInFolder(await resolveEntry(root, path));
        return null;
      }),
    'link:resolve': async (_window, source, links) =>
      (await indexer.ask('resolve', source, links)) ?? links.map(() => null),
    'link:create': (_window, source, link) =>
      change(async (root) => {
        // El enlace puede verse roto porque el índice aún no conoce la nota: se comprueba antes.
        const known = await indexer.ask('locate', source, link);
        if (known === null) throw new GrafoError('index-not-ready');
        if (known.path !== null) return known.path;
        const path = newNotePath(link, source);
        if (path === null) throw new GrafoError('invalid-request');
        await createNoteAt(root, path);
        return path;
      }),
    'link:suggest': async (_window, source) => (await indexer.ask('suggest', source)) ?? [],
    'link:parts': async (_window, source, target) =>
      (await indexer.ask('partsOf', source, target)) ?? { headings: [], blocks: [] },
    'links:of': async (_window, path) =>
      (await indexer.ask('linksOf', path)) ?? { backlinks: { items: [], total: 0 }, outgoing: [] },
    'links:mentions': async (_window, path) =>
      (await indexer.ask('mentionsOf', path)) ?? { items: [], isTruncated: false },
    'links:link-mention': (_window, path, mention) =>
      session.run(async (root) => {
        const text = await indexer.ask('linkMention', path, mention);
        if (text === null) throw new GrafoError('mention-changed');
        const result = await saveNote(root, mention.path, text, mention.version);
        if (result.status !== 'saved') throw new GrafoError('mention-changed');
        indexer.sync([mention.path], false);
        return null;
      }),
    'attachment:save': (_window, name, type, bytes) => {
      const extension = imageExtensionOf(type);
      if (extension === null) throw new GrafoError('invalid-request');
      return session.run(async (root) => {
        const messages = messagesFor(settings.current.language);
        let folder = settings.attachmentFolder(root);
        if (folder === undefined) {
          // Se fija ahora: cambiar de idioma no debe repartir los adjuntos en dos carpetas.
          folder = messages.attachmentFolder;
          await settings.setAttachmentFolder(root, folder);
        }
        const base = attachmentName(name, messages.pastedImage, new Date());
        const path = await saveAttachment(root, folder, base, extension, bytes);
        indexer.sync([], true);
        return path;
      });
    },
    'attachment:set-folder': (_window, folder) =>
      session.run(async (root) => {
        if (folder !== '' && !(await isFolder(await resolveEntry(root, folder)))) {
          throw new GrafoError('invalid-request');
        }
        return settings.setAttachmentFolder(root, folder);
      }),
    'web:open': async (_window, url) => {
      await shell.openExternal(url);
      return null;
    },
    'web:load-image': (_window, url) => loadWebImage(url),
    'index:rebuild': () =>
      session.run(async () => {
        await indexer.rebuild();
        return null;
      }),
    'index:aliases': async () => (await indexer.ask('aliases')) ?? [],
    'index:tags': async () => (await indexer.ask('tags')) ?? [],
    'index:attachments': async () => (await indexer.ask('attachments')) ?? [],
    'search:notes': async (_window, text) => {
      const results = await indexer.search(text);
      if (results === null) throw new GrafoError('index-not-ready');
      return results;
    },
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
