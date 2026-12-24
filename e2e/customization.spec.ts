import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { target } from './target';

let folder: string;
let vault: string;
let userData: string;
let app: ElectronApplication;
let page: Page;

const button = (name: string | RegExp): Locator =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const read = (name: string): Promise<string> => readFile(join(vault, name), 'utf8');
const dialog = (name: string): Locator => page.getByRole('dialog', { name });
const colorOf = (variable: string): Promise<string> =>
  page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('${variable}')`);

async function launch(): Promise<void> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  app = await electron.launch({
    ...target,
    // Playwright impone un tema claro si no se le dice que no.
    colorScheme: null,
    env: { ...env, GRAFO_USER_DATA: userData },
  });
  page = await app.firstWindow();
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(row('Uno')).toBeVisible();
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(vault);
  await mkdir(userData);
  await writeFile(join(vault, 'Uno.md'), 'original\n');
  await writeFile(join(vault, 'Dos.md'), 'texto dos\n');
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      language: 'es',
      recentVaults: [{ path: vault, name: 'Bóveda', lastOpened: 1 }],
    }),
  );
  await launch();
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

test('el tema y los estilos se aplican al momento y se recuerdan', async () => {
  await press(',');
  const theme = page.getByLabel('Tema');
  await theme.selectOption('Oscuro');
  await expect.poll(() => colorOf('--paper')).toBe('#1d1a17');
  await theme.selectOption('Claro');
  await expect.poll(() => colorOf('--paper')).toBe('#f6f1e7');

  await page.getByLabel('Estilos CSS propios').fill(':root { --accent: #123456; }');
  await expect.poll(() => colorOf('--accent')).toBe('#123456');
  await page.keyboard.press('Escape');
  await expect(dialog('Ajustes')).toHaveCount(0);
  await app.close();

  await launch();
  await expect.poll(() => colorOf('--accent')).toBe('#123456');
  // Aunque los estilos lo oculten todo, el atajo los quita.
  await press(',');
  await page.getByLabel('Estilos CSS propios').fill('.app { display: none; }');
  await expect(page.locator('.app')).toBeHidden();
  await press('Shift+u');
  await expect(page.locator('.app')).toBeVisible();
});

test('los atajos se cambian, avisan de los conflictos y se restauran', async () => {
  await press(',');
  await button('Atajos').click();
  const change = button('Cambiar el atajo de «Ir a una nota»');
  await change.click();
  await page.keyboard.press('k');
  await expect(page.getByRole('alert')).toContainText('Usa Ctrl');
  await press('c');
  await expect(page.getByRole('alert')).toContainText('reservada');
  await press('g');
  await expect(page.getByRole('alert')).toContainText('Ya la usa');
  await button('Usarla aquí').click();
  await expect(change).toHaveText(/G$/);
  await page.keyboard.press('Escape');

  await press('g');
  await expect(page.locator('.palette').getByRole('combobox')).toBeVisible();
  await page.keyboard.press('Escape');
  await press('o');
  await expect(page.locator('.palette')).toHaveCount(0);

  await press(',');
  await button('Atajos').click();
  await button('Restaurar todos').click();
  await expect(change).toHaveText(/O$/);
});

test('recupera una versión anterior y una nota borrada', async () => {
  await row('Uno').click();
  await page.locator('.cm-content').click();
  await press('a');
  await page.keyboard.type('cambiado');
  await expect.poll(() => read('Uno.md')).toBe('cambiado');

  await press('p');
  await page.keyboard.type('historial');
  await page.keyboard.press('Enter');
  const history = dialog('Historial de versiones');
  await expect(history.locator('pre')).toHaveText('original\n');
  await history.getByRole('button', { name: 'Restaurar esta versión' }).click();
  await expect(history).toHaveCount(0);
  await expect.poll(() => read('Uno.md')).toBe('original\n');
  await expect(page.locator('.cm-content')).toContainText('original');

  // Borrada desde fuera: el índice aún sabía lo que tenía.
  await rm(join(vault, 'Dos.md'));
  await expect(row('Dos')).toHaveCount(0);
  await expect(async () => {
    await press('p');
    await page.keyboard.type('historial');
    await page.keyboard.press('Enter');
    const options = history.locator('optgroup[label="Ya no están en la bóveda"] option');
    await expect(options)
      .toHaveText(['Dos.md'], { timeout: 500 })
      .finally(async () => {
        if ((await options.count()) === 0) await page.keyboard.press('Escape');
      });
  }).toPass();
  await history.getByLabel('Archivo').selectOption('Dos.md');
  await expect(history.locator('pre')).toHaveText('texto dos\n');
  await history.getByRole('button', { name: 'Restaurar esta versión' }).click();
  await expect(row('Dos')).toBeVisible();
  expect(await read('Dos.md')).toBe('texto dos\n');
});

test('lo que cambia otra aplicación queda en el historial', async () => {
  await row('Uno').click();
  await expect(page.locator('.index-status')).toContainText('enlaces');
  await writeFile(join(vault, 'Uno.md'), 'desde fuera\n');
  await expect(page.locator('.cm-content')).toContainText('desde fuera');
  await expect
    .poll(() =>
      page.evaluate(
        `window.grafo.invoke('history:versions', 'Uno.md').then((r) => r.value.length)`,
      ),
    )
    .toBe(1);
});
