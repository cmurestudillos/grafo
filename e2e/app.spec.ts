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
let vault: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  await mkdir(join(vault, 'ideas'), { recursive: true });
  await writeFile(join(vault, 'Inicio.md'), '# Inicio');
  await writeFile(join(vault, 'ideas', 'Una idea.md'), '');

  const userData = join(folder, 'user-data');
  await mkdir(userData);
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      language: 'es',
      recentVaults: [{ path: join(folder, 'borrada'), name: 'borrada', lastOpened: 1 }],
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

test('abre una carpeta, lista sus notas y la recuerda', async () => {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, vault);
  await page.getByRole('button', { name: 'Abrir una carpeta' }).click();

  await expect(page.getByRole('heading', { name: 'Bóveda' })).toBeVisible();
  await expect(page.getByText('2 notas')).toBeVisible();
  await expect(page.getByRole('treeitem')).toHaveText(['ideas', 'Inicio']);
  await page.getByRole('treeitem', { name: 'ideas' }).click();
  await expect(page.getByRole('treeitem')).toHaveText(['ideas', 'Una idea', 'Inicio']);

  await page.getByRole('button', { name: 'Cambiar de bóveda' }).click();
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(page.getByText('2 notas')).toBeVisible();
});

test('crea una bóveda vacía', async () => {
  await app.evaluate(
    ({ dialog }, path) => {
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: path });
    },
    join(folder, 'Nueva'),
  );
  await page.getByRole('button', { name: 'Crear una bóveda' }).click();
  await expect(page.getByRole('heading', { name: 'Nueva' })).toBeVisible();
  await expect(page.getByText('Esta bóveda todavía no tiene notas.')).toBeVisible();
});

test('avisa si una bóveda reciente ya no existe', async () => {
  await page.getByRole('button', { name: /^borrada/ }).click();
  await expect(page.getByRole('alert')).toContainText('La carpeta ya no existe');
});

test('cambia de idioma', async () => {
  await page.getByLabel('Idioma').selectOption('en');
  await expect(page.getByRole('button', { name: 'Open a folder' })).toBeVisible();
});

test('aísla el renderer de Node y rechaza rutas arbitrarias', async () => {
  const result = await page.evaluate(async (path) => {
    const scope = globalThis as unknown as {
      grafo: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
    };
    return {
      hasRequire: 'require' in globalThis,
      hasProcess: 'process' in globalThis,
      reply: await scope.grafo.invoke('vault:open-recent', path),
    };
  }, vault);
  expect(result).toEqual({
    hasRequire: false,
    hasProcess: false,
    reply: { ok: false, code: 'invalid-request' },
  });
});
