import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { target } from './target';

let folder: string;
let app: ElectronApplication;
let page: Page;

test.skip(process.platform === 'darwin', 'En macOS el menú está en la barra del sistema');

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  const vault = join(folder, 'Bóveda');
  await mkdir(vault);
  await writeFile(join(vault, 'Inicio.md'), '# Inicio');
  const userData = join(folder, 'user-data');
  await mkdir(userData);
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      language: 'es',
      recentVaults: [{ path: vault, name: 'Bóveda', lastOpened: 1 }],
    }),
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  app = await electron.launch({ ...target, env: { ...env, GRAFO_USER_DATA: userData } });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

const zoomLevel = (): Promise<number | undefined> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.zoomLevel);

test('el menú propio abre los ajustes, cambia el zoom y se cierra al volver a pulsar', async () => {
  const button = page.getByRole('button', { name: 'Menú', exact: true });
  const menu = page.getByRole('menu', { name: 'Menú' });
  await button.click();
  await expect(menu.getByRole('menuitem', { name: 'Cambiar de bóveda' })).toHaveCount(0);
  await button.click();
  await expect(menu).toHaveCount(0);

  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await button.click();
  await expect(menu.getByRole('menuitem', { name: 'Cambiar de bóveda' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Acercar' }).click();
  await expect.poll(zoomLevel).toBe(0.5);
  await button.click();
  await menu.getByRole('menuitem', { name: 'Tamaño original' }).click();
  await expect.poll(zoomLevel).toBe(0);

  await button.click();
  await menu.getByRole('menuitem', { name: 'Abrir los ajustes' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('la última pestaña y su botón no quedan bajo los botones de la ventana', async () => {
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await page.getByRole('treeitem', { name: 'Inicio' }).click();
  for (let count = 0; count < 12; count++) await page.keyboard.press('ControlOrMeta+t');
  await expect(page.getByRole('tab')).toHaveCount(13);

  const limit = await page.evaluate(() => {
    const scope = globalThis as unknown as {
      innerWidth: number;
      navigator: {
        windowControlsOverlay: {
          visible: boolean;
          getTitlebarAreaRect: () => { right: number };
        };
      };
    };
    const { windowControlsOverlay: overlay } = scope.navigator;
    return overlay.visible ? overlay.getTitlebarAreaRect().right : scope.innerWidth;
  });
  const box = await page.locator('.tab-bar > button').boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(limit);
});
