import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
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
let userData: string;
let app: ElectronApplication;
let page: Page;

const indexes = async (): Promise<string[]> =>
  (await readdir(join(userData, 'indexes'))).filter((name) => name.endsWith('.sqlite'));

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(vault);
  await mkdir(userData);
  await writeFile(join(vault, 'Inicio.md'), '[[Otra]] [[Nada]] #uno');
  await writeFile(join(vault, 'Otra.md'), '![[foto.png]]');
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
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

test('mantiene el índice al día con los cambios propios y externos', async () => {
  await expect(page.getByText('3 enlaces · 2 rotos · 1 tag', { exact: true })).toBeVisible();

  await writeFile(join(vault, 'foto.png'), '');
  await expect(page.getByText('3 enlaces · 1 roto · 1 tag', { exact: true })).toBeVisible();
  await writeFile(join(vault, 'Nada.md'), '#dos');
  await expect(page.getByText('3 enlaces · 0 rotos · 2 tags', { exact: true })).toBeVisible();

  await page.getByRole('treeitem', { name: 'Nada' }).click();
  await page.getByRole('textbox', { name: 'Contenido de Nada' }).click();
  await page.keyboard.type('[[Inicio]] ');
  await expect(page.getByText('4 enlaces · 0 rotos · 2 tags', { exact: true })).toBeVisible();
});

test('regenera el índice y lo borra al olvidar la bóveda', async () => {
  const stats = page.getByText('3 enlaces · 2 rotos · 1 tag', { exact: true });
  await expect(stats).toBeVisible();
  await page.getByRole('button', { name: 'Regenerar el índice' }).click();
  await expect(stats).toBeVisible();
  // Mientras se regenera, el archivo desaparece un momento.
  await expect.poll(indexes).toHaveLength(1);
  expect(await readdir(vault)).toHaveLength(2);

  await page.getByRole('button', { name: 'Cambiar de bóveda' }).click();
  await page.getByRole('button', { name: 'Quitar Bóveda de la lista' }).click();
  await expect.poll(indexes).toEqual([]);
});
