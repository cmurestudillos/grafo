import { create } from 'zustand';
import type { ErrorCode } from '../../shared/errors';
import type { IpcArgs, IpcChannel, IpcResult } from '../../shared/ipc';
import type { AppSettings, Language, OpenedVault } from '../../shared/types';

interface AppState {
  /** `null` hasta que main responde con las preferencias. */
  settings: AppSettings | null;
  vault: OpenedVault | null;
  busy: boolean;
  error: ErrorCode | null;
  loadSettings: () => Promise<void>;
  setLanguage: (language: Language) => Promise<void>;
  pickVault: () => Promise<void>;
  createVault: () => Promise<void>;
  openRecent: (path: string) => Promise<void>;
  forgetRecent: (path: string) => Promise<void>;
  closeVault: () => void;
  dismissError: () => void;
}

export const useAppStore = create<AppState>()((set) => {
  async function call<C extends IpcChannel>(
    channel: C,
    ...args: IpcArgs<C>
  ): Promise<IpcResult<C> | undefined> {
    const reply = await window.grafo.invoke(channel, ...args);
    if (reply.ok) return reply.value;
    set({ error: reply.code });
    return undefined;
  }

  async function open(request: () => Promise<OpenedVault | null | undefined>): Promise<void> {
    set({ busy: true, error: null });
    const vault = await request();
    if (vault) set({ vault });
    // Abrir una bóveda cambia la lista de recientes.
    const settings = await call('settings:get');
    set({ busy: false, ...(settings && { settings }) });
  }

  return {
    settings: null,
    vault: null,
    busy: false,
    error: null,
    loadSettings: async () => {
      const settings = await call('settings:get');
      if (settings) set({ settings });
    },
    setLanguage: async (language) => {
      const settings = await call('settings:set-language', language);
      if (settings) set({ settings });
    },
    pickVault: () => open(() => call('vault:pick')),
    createVault: () => open(() => call('vault:create')),
    openRecent: (path) => open(() => call('vault:open-recent', path)),
    forgetRecent: async (path) => {
      const settings = await call('vault:forget-recent', path);
      if (settings) set({ settings });
    },
    closeVault: () => {
      set({ vault: null, error: null });
    },
    dismissError: () => {
      set({ error: null });
    },
  };
});
