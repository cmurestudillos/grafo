import { contextBridge, ipcRenderer } from 'electron';
import { IPC_EVENTS, isIpcChannel, type GrafoApi, type IpcReply } from '../shared/ipc';

const api: GrafoApi = {
  invoke: (channel, ...args) => {
    if (!isIpcChannel(channel)) {
      const reply: IpcReply<never> = { ok: false, code: 'invalid-request' };
      return Promise.resolve(reply);
    }
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (event, listener) => {
    if (!IPC_EVENTS.includes(event)) return () => undefined;
    // El evento de Electron da acceso a `ipcRenderer`: no se entrega al renderer.
    const forward = (_event: unknown, payload: Parameters<typeof listener>[0]) => {
      listener(payload);
    };
    ipcRenderer.on(event, forward);
    return () => {
      ipcRenderer.off(event, forward);
    };
  },
};

contextBridge.exposeInMainWorld('grafo', api);
