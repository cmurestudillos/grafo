import { join } from 'node:path';
import { BrowserWindow, nativeTheme } from 'electron';

export function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1100,
    height: 740,
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: 'Grafo',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1d1a17' : '#f6f1e7',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // La ventana solo muestra la interfaz de Grafo: ni navega ni abre otras ventanas.
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  window.once('ready-to-show', () => {
    window.show();
  });

  const devServer = process.env['ELECTRON_RENDERER_URL'];
  void (devServer === undefined
    ? window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
    : window.loadURL(devServer));
  return window;
}
