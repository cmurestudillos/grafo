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

/** Los estilos calculados, porque los clics de Playwright no pasan por las zonas de arrastre. */
const dragOf = (selector: string): Promise<string> =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const scope = globalThis as unknown as {
        getComputedStyle: (target: unknown) => { getPropertyValue: (name: string) => string };
      };
      return scope.getComputedStyle(element).getPropertyValue('app-region');
    });

/** Fin de la zona libre de botones y altura de estos, en píxeles de la página. */
const freeArea = () =>
  page.evaluate(() => {
    const scope = globalThis as unknown as {
      navigator: {
        windowControlsOverlay: {
          getTitlebarAreaRect: () => { right: number; height: number };
        };
      };
    };
    const { right, height } = scope.navigator.windowControlsOverlay.getTitlebarAreaRect();
    return { right, height };
  });

test('ninguna pestaña queda bajo los botones de la ventana', async () => {
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await page.getByRole('treeitem', { name: 'Inicio' }).click();
  for (let count = 0; count < 24; count++) await page.keyboard.press('ControlOrMeta+t');
  await expect(page.getByRole('tab')).toHaveCount(25);

  const { right: limit } = await freeArea();
  expect(limit).toBeGreaterThan(0);
  const tabs = await page.locator('.tabs').boundingBox();
  const button = await page.locator('.tab-bar > button').boundingBox();
  if (!tabs || !button) throw new Error('Faltan las pestañas');
  expect(tabs.x + tabs.width).toBeLessThanOrEqual(button.x);
  expect(button.x + button.width).toBeLessThanOrEqual(limit);
  // La recién abierta es la última, y se desplaza hasta verse.
  await expect(page.getByRole('tab').last()).toBeInViewport({ ratio: 0.9 });
  await expect(page.getByRole('tab').first()).not.toBeInViewport();
  await page.locator('.tabs').hover();
  await page.mouse.wheel(0, -5000);
  await expect(page.getByRole('tab').first()).toBeInViewport({ ratio: 0.9 });
});

test('no se arrastra la ventana desde el divisor ni con un menú o un diálogo abierto', async () => {
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await page.getByRole('treeitem', { name: 'Inicio' }).click();
  await page.keyboard.press('ControlOrMeta+p');
  await page.keyboard.type('Dividir a la');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pane')).toHaveCount(2);
  expect(await dragOf('.divider')).toBe('no-drag');
  expect(await dragOf('.tab-bar')).toBe('drag');

  await page.getByRole('button', { name: 'Menú', exact: true }).click();
  expect(await dragOf('.tab-bar')).toBe('no-drag');
  await page.keyboard.press('Escape');
  expect(await dragOf('.tab-bar')).toBe('drag');
  await page.keyboard.press('ControlOrMeta+p');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await dragOf('.tab-bar')).toBe('no-drag');
});

test('los botones de la ventana siguen el zoom y el color del CSS propio', async () => {
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  for (const level of [-2, 1, 0]) {
    await app.evaluate(({ BrowserWindow }, value) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window) window.webContents.zoomLevel = value;
    }, level);
    await expect
      .poll(async () => Math.abs((await freeArea()).height - 37))
      .toBeLessThanOrEqual(1.5);
  }

  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    const original = window.setTitleBarOverlay.bind(window);
    window.setTitleBarOverlay = (options) => {
      (globalThis as { symbolColor?: string | undefined }).symbolColor = options.symbolColor;
      original(options);
    };
  });
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByLabel('Estilos CSS propios').fill(':root { --ink: rgb(238 238 238) }');
  await expect
    .poll(() => app.evaluate(() => (globalThis as { symbolColor?: string }).symbolColor))
    .toBe('#eeeeee');
});
