import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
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
let app: ElectronApplication;
let page: Page;

const title = (): Locator => page.locator('.note > header h2');
const options = (): Locator => page.getByRole('option');
const search = (): Locator => page.getByRole('searchbox', { name: 'Buscar en las notas' });
const found = (): Locator => page.locator('.search .found');
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);

async function run(command: string): Promise<void> {
  await press('p');
  await page.keyboard.type(command);
  await expect(options().first()).toContainText(command);
  await page.keyboard.press('Enter');
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  await mkdir(join(vault, 'viajes'), { recursive: true });
  await writeFile(join(vault, 'Inicio.md'), 'hola\n');
  await writeFile(
    join(vault, 'viajes', 'Japón.md'),
    `---\naliases: [Nipón]\n---\n${'relleno\n\n'.repeat(80)}un café en Tokio #viaje\n`,
  );
  await writeFile(join(vault, 'viajes', 'Roma.md'), `cafe\n\n${'a'.repeat(40)}b\n`);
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
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(page.getByText('0 enlaces · 0 rotos · 1 tag', { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

test('el quick switcher abre por letras sueltas o alias, recuerda las recientes y crea', async () => {
  await press('o');
  await page.keyboard.type('jpn');
  await expect(options().first()).toContainText('Japón');
  await page.keyboard.press('Enter');
  await expect(title()).toHaveText('Japón');
  await expect(page.locator('.cm-content')).toBeFocused();

  await press('o');
  await page.keyboard.type('inicio');
  await page.keyboard.press('Enter');
  await expect(title()).toHaveText('Inicio');
  await press('o');
  await expect(options().first()).toContainText('Japón');
  await page.keyboard.type('nipon');
  await expect(options().first()).toContainText('Nipón');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.cm-content')).toBeFocused();

  await press('o');
  await page.keyboard.type('viajes/Lima');
  await expect(options()).toHaveText(['Crear «viajes/Lima»']);
  await page.keyboard.press('Enter');
  await expect(title()).toHaveText('Lima');
  expect(await readdir(join(vault, 'viajes'))).toContain('Lima.md');
});

test('la paleta ejecuta acciones con el teclado', async () => {
  await press('p');
  await expect(options().filter({ hasText: 'Cambiar nombre' })).toHaveCount(0);
  await press('p');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('treeitem', { name: 'Inicio' }).click();
  await run('Ver la nota en modo lectura');
  await expect(page.getByRole('article')).toContainText('hola');
  await run('Mover a otra carpeta');
  await expect(options()).toHaveText(['viajes']);
  await page.keyboard.press('Enter');
  await expect.poll(() => readdir(join(vault, 'viajes'))).toContain('Inicio.md');

  await press('Shift+f');
  await run('Cambiar nombre');
  await page.getByLabel('Nombre nuevo').fill('Portada');
  await page.keyboard.press('Enter');
  await expect(title()).toHaveText('Portada');
  await run('Idioma: inglés');
  await press('p');
  await expect(options().filter({ hasText: 'Go to a note' })).toBeVisible();
});

test('busca con operadores y va a la línea', async () => {
  await press('Shift+f');
  await expect(search()).toBeFocused();
  await page.keyboard.type('café');
  await expect(found()).toHaveCount(2);
  await search().fill('cafe tag:viaje');
  await expect(found()).toHaveText(['Japón viajes']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(title()).toHaveText('Japón');
  await expect(page.getByText('un café en Tokio').last()).toBeInViewport();

  await search().fill('nuevo');
  await expect(page.getByText('Ninguna nota coincide.')).toBeVisible();
  await writeFile(join(vault, 'Otra.md'), 'algo nuevo');
  await expect(found()).toHaveText(['Otra']);
  await search().fill('/(/');
  await expect(page.getByRole('alert')).toContainText('no es válida');
  await page.getByRole('button', { name: 'Ver notas y carpetas' }).click();
  await expect(page.getByRole('treeitem', { name: 'viajes' })).toBeVisible();
});

test('una regex que no acaba no bloquea la búsqueda siguiente', async () => {
  await press('Shift+f');
  await search().fill('/(a+)+$/');
  await expect(page.getByRole('alert')).toContainText('tarda demasiado', { timeout: 9_000 });
  await search().fill('/(a+)+c$/');
  await page.waitForTimeout(400);
  await search().fill('hola');
  await expect(found()).toHaveText(['Inicio'], { timeout: 2_000 });
});
