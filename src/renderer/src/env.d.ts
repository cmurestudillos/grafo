import type { GrafoApi } from '../../shared/ipc';

declare global {
  interface Window {
    readonly grafo: GrafoApi;
  }
}
