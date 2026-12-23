import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { languageFromLocale } from '../shared/i18n';
import { registerIpc } from './ipc';
import { SettingsStore } from './settings';
import { createMainWindow } from './window';

// Los tests e2e usan su propia carpeta para no tocar las preferencias reales.
const testUserData = process.env['GRAFO_USER_DATA'];
if (testUserData !== undefined) app.setPath('userData', testUserData);

async function start(): Promise<void> {
  await app.whenReady();
  const settings = await SettingsStore.load(
    join(app.getPath('userData'), 'settings.json'),
    languageFromLocale(app.getLocale()),
  );
  registerIpc(settings);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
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
