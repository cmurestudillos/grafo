import { BrowserWindow, dialog, ipcMain } from 'electron';
import { GrafoError } from '../shared/errors';
import { messagesFor } from '../shared/i18n';
import {
  parseIpcArgs,
  type IpcArgs,
  type IpcChannel,
  type IpcReply,
  type IpcResult,
} from '../shared/ipc';
import type { OpenedVault } from '../shared/types';
import { vaultName, type SettingsStore } from './settings';
import { createVaultFolder } from './vault/createVault';
import { listNotes } from './vault/listNotes';

type Handlers = {
  [C in IpcChannel]: (
    window: BrowserWindow,
    ...args: IpcArgs<C>
  ) => IpcResult<C> | Promise<IpcResult<C>>;
};

export function registerIpc(settings: SettingsStore): void {
  const openVault = async (path: string): Promise<OpenedVault> => {
    const listing = await listNotes(path);
    await settings.rememberVault(path);
    return { path, name: vaultName(path), ...listing };
  };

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
    'vault:forget-recent': (_window, path) => settings.forgetVault(path),
  };

  for (const channel of Object.keys(handlers) as IpcChannel[]) {
    handle(channel, handlers[channel]);
  }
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
