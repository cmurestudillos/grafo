import { join } from 'node:path';
import { app, BrowserWindow, dialog, nativeTheme, session } from 'electron';
import type { Messages } from '../shared/i18n';
import type { IpcEventName, WindowAction } from '../shared/ipc';
import { PLUGIN_SCHEME } from '../shared/plugins';

/** Si la interfaz no contesta en este tiempo, decide el usuario. */
const CLOSE_REPLY_TIMEOUT_MS = 5_000;

/** Tira superior de la interfaz, sin zoom: `--title-height` en `styles.css`. */
const TITLE_STRIP_HEIGHT = 38;
/** Lo que suma o resta cada paso, como en el menú de Electron. */
const ZOOM_STEP = 0.5;

const closeReplies = new WeakMap<BrowserWindow, (saved: boolean) => void>();
/** Ventanas cuya interfaz ya escucha. Antes de eso no puede haber nada sin guardar. */
const listening = new WeakSet<BrowserWindow>();
let quitting = false;

export function markAsListening(window: BrowserWindow): void {
  listening.add(window);
}

export function replyToCloseRequest(window: BrowserWindow, saved: boolean): void {
  closeReplies.get(window)?.(saved);
}

export function runInWindow(window: BrowserWindow, action: WindowAction): void {
  const { webContents } = window;
  switch (action) {
    case 'zoom-in':
      webContents.zoomLevel += ZOOM_STEP;
      break;
    case 'zoom-out':
      webContents.zoomLevel -= ZOOM_STEP;
      break;
    case 'zoom-reset':
      webContents.zoomLevel = 0;
      break;
    case 'toggle-full-screen':
      window.setFullScreen(!window.isFullScreen());
      break;
    case 'quit':
      app.quit();
  }
}

/** Botones de la ventana, sobre el fondo de la interfaz. */
const titleBarOverlay = (symbolColor: string, zoomFactor: number) => ({
  color: '#00000000',
  symbolColor,
  // Un píxel menos que la tira, para no tapar su borde.
  height: Math.round(TITLE_STRIP_HEIGHT * zoomFactor) - 1,
});

/** La interfaz lo pide al cambiar su color de texto o el zoom. */
export function styleButtons(window: BrowserWindow, color: string): void {
  // En macOS los botones son los del sistema y no cambian.
  if (process.platform === 'darwin') return;
  window.setTitleBarOverlay(titleBarOverlay(color, window.webContents.zoomFactor));
}

/**
 * La interfaz no usa la red, y los plugins no deben poder usarla: lo que se escape de su política
 * de contenido, como WebRTC, acaba en un proxy que no existe.
 */
export async function blockNetwork(): Promise<void> {
  const isDevelopment = process.env['ELECTRON_RENDERER_URL'] !== undefined;
  await session.defaultSession.setProxy({
    proxyRules: 'socks5://127.0.0.1:9',
    // En desarrollo, la interfaz se sirve desde este mismo equipo.
    proxyBypassRules: isDevelopment ? '' : '<-loopback>',
  });
}

export function createMainWindow(messages: () => Messages): BrowserWindow {
  const window = new BrowserWindow({
    width: 1100,
    height: 740,
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: 'Grafo',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(nativeTheme.shouldUseDarkColors ? '#ebe4d8' : '#2b2622', 1),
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
  window.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && !event.url.startsWith(`${PLUGIN_SCHEME}:`)) event.preventDefault();
  });
  window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  saveBeforeClosing(window, messages);
  window.once('ready-to-show', () => {
    window.show();
  });

  const devServer = process.env['ELECTRON_RENDERER_URL'];
  void (devServer === undefined
    ? window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
    : window.loadURL(devServer));
  return window;
}

/** Retiene el cierre hasta que el renderer guarda lo pendiente. */
function saveBeforeClosing(window: BrowserWindow, messages: () => Messages): void {
  const close = async (): Promise<void> => {
    const saved = await new Promise<boolean>((resolve) => {
      closeReplies.set(window, resolve);
      setTimeout(resolve, CLOSE_REPLY_TIMEOUT_MS, false);
      window.webContents.send('window:close-request' satisfies IpcEventName, null);
    });
    if (!saved) {
      const { dialogUnsaved, dialogUnsavedDetail, closeAnyway, cancel } = messages();
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: dialogUnsaved,
        detail: dialogUnsavedDetail,
        buttons: [cancel, closeAnyway],
        defaultId: 0,
        cancelId: 0,
      });
      if (response === 0) {
        quitting = false;
        return;
      }
    }
    // `destroy` no vuelve a emitir `close`, pero tampoco reanuda la salida que se canceló.
    window.destroy();
    if (quitting) app.quit();
  };

  let closing = false;
  window.on('close', (event) => {
    if (window.webContents.isCrashed() || !listening.has(window)) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    void close().finally(() => {
      closing = false;
    });
  });
}

app.on('before-quit', () => {
  quitting = true;
});
