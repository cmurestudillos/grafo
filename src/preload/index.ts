import { contextBridge, ipcRenderer } from 'electron';
import { isIpcChannel, type GrafoApi, type IpcReply } from '../shared/ipc';

const api: GrafoApi = {
  invoke: (channel, ...args) => {
    if (!isIpcChannel(channel)) {
      const reply: IpcReply<never> = { ok: false, code: 'invalid-request' };
      return Promise.resolve(reply);
    }
    return ipcRenderer.invoke(channel, ...args);
  },
};

contextBridge.exposeInMainWorld('grafo', api);
