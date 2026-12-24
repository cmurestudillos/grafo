import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme } from 'electron';
import { languageFromLocale, messagesFor } from '../shared/i18n';
import { registerIpc } from './ipc';
import { registerSchemes, serveImages } from './images';
import { PluginStore } from './plugins/plugins';
import { servePlugins } from './plugins/protocol';
import { installMenu } from './menu';
import { SettingsStore } from './settings';
import { SnapshotStore } from './snapshots';
import { blockNetwork, createMainWindow } from './window';

// Los tests e2e usan su propia carpeta para no tocar las preferencias reales.
const testUserData = process.env['GRAFO_USER_DATA'];
if (testUserData !== undefined) app.setPath('userData', testUserData);

registerSchemes();

async function start(): Promise<void> {
  await app.whenReady();
  await blockNetwork();
  const settings = await SettingsStore.load(
    join(app.getPath('userData'), 'settings.json'),
    languageFromLocale(app.getLocale()),
  );
  nativeTheme.themeSource = settings.current.theme;
  const snapshots = new SnapshotStore(
    join(app.getPath('userData'), 'snapshots'),
    () => settings.current.snapshots,
  );
  const plugins = new PluginStore(join(app.getPath('userData'), 'plugins'));
  const vault = registerIpc(
    { snapshots, plugins },
    settings,
    join(app.getPath('userData'), 'indexes'),
    join(app.getPath('userData'), 'backups'),
    join(app.getPath('userData'), 'layouts'),
    join(app.getPath('userData'), 'graphs'),
    join(app.getPath('userData'), 'organization'),
  );
  serveImages(() => vault.root);
  servePlugins(() => vault.root, plugins);
  installMenu(messagesFor(settings.current.language));
  const openWindow = (): void => {
    createMainWindow(() => messagesFor(settings.current.language));
  };
  openWindow();

  // En macOS la aplicación sigue viva sin ventanas: que no siga vigilando la bóveda.
  app.on('window-all-closed', () => void vault.close());
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  start().catch((error: unknown) => {
    console.error('[main]', error);
    app.exit(1);
  });
} else {
  app.quit();
}
