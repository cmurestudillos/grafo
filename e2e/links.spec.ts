import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const disk = (path: string): Promise<string> => readFile(join(vault, path), 'utf8');
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
const section = (name: string): Locator => page.getByRole('region', { name, exact: true });
const editor = (): Locator => page.locator('.cm-content');
const title = (): Locator => page.locator('.note > header h2');

async function openNote(name: string): Promise<void> {
  await row(name).click();
  await expect(title()).toHaveText(name);
}

async function rename(name: string, to: string): Promise<void> {
  await row(name).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre nuevo').fill(to);
  await page.keyboard.press('Enter');
}

/** Escribe al final de la nota abierta. */
async function append(text: string): Promise<void> {
  await editor().click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await page.keyboard.type(text);
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  await mkdir(join(vault, 'ideas'), { recursive: true });
  await writeFile(join(vault, 'Inicio.md'), 'primera\n\nver [[Plan]] y [[Nada]]\n\n');
  await writeFile(join(vault, 'Plan.md'), '---\naliases: [Ruta]\n---\n# Meta uno\n\ntexto ^b1\n');
  await writeFile(join(vault, 'ideas', 'Suelta.md'), 'arriba\n\nel plan de siempre\n');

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
  await expect(page.getByText('2 enlaces · 1 roto · 0 tags', { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

test('renombra actualizando los enlaces de la nota abierta y lo deshace', async () => {
  const before = await disk('Inicio.md');
  await openNote('Inicio');
  await rename('Plan', 'Proyecto');
  await expect(page.getByText('Se han actualizado los enlaces de 1 nota.')).toBeVisible();
  expect(await disk('Inicio.md')).toBe(before.replace('[[Plan]]', '[[Proyecto]]'));
  await expect(editor()).toContainText('ver Proyecto y');
  await expect(page.getByRole('alert')).toBeHidden();

  await button('Deshacer').click();
  await expect(page.getByText('«Plan» vuelve a estar como antes')).toBeVisible();
  expect(await disk('Inicio.md')).toBe(before);
  await expect(editor()).toContainText('ver Plan y');
  expect((await readdir(vault)).sort()).toEqual(['Inicio.md', 'Plan.md', 'ideas']);
});

test('deshacer respeta lo escrito después', async () => {
  await openNote('Inicio');
  await rename('Plan', 'Proyecto');
  await expect(editor()).toContainText('ver Proyecto y');
  await append('más');
  await button('Deshacer').click();
  await expect(page.getByText('Se conserva lo que has escrito después en: Inicio.')).toBeVisible();
  expect(await disk('Inicio.md')).toBe('primera\n\nver [[Plan]] y [[Nada]]\n\nmás');
});

test('distingue los enlaces rotos en live preview y un clic crea la nota', async () => {
  await rm(join(vault, 'Inicio.md'));
  await writeFile(join(vault, 'ideas', 'Suelta.md'), 'primera\n\n[[Plan]] [[Nada]] [[foto.png]]');
  await row('ideas').click();
  await openNote('Suelta');
  const broken = page.locator('.live-link.broken');
  await expect(broken).toHaveText(['Nada', 'foto.png']);
  await broken.last().click();
  await expect(page.getByText('«foto.png» no existe en esta bóveda.')).toBeVisible();
  await broken.first().click();
  await expect(title()).toHaveText('Nada');
  expect((await readdir(join(vault, 'ideas'))).sort()).toEqual(['Nada.md', 'Suelta.md']);
  await openNote('Suelta');
  await expect(broken).toHaveText(['foto.png']);
});

test('muestra backlinks, salientes y menciones, y las enlaza', async () => {
  await openNote('Plan');
  await button('Enlaces de la nota').click();
  await expect(section('Enlazan aquí').locator('.context')).toHaveText('ver [[Plan]] y [[Nada]]');
  await expect(section('Enlaces salientes')).toContainText('Esta nota no enlaza a nada.');

  const mentions = section('Menciones sin enlazar');
  await mentions.getByRole('button', { name: 'Menciones sin enlazar' }).click();
  await expect(mentions.locator('.context')).toHaveText('el plan de siempre');
  await mentions.getByRole('button', { name: 'Enlazar', exact: true }).click();
  await expect(mentions).toContainText('Ninguna otra nota la menciona.');
  expect(await disk('ideas/Suelta.md')).toBe('arriba\n\nel [[plan]] de siempre\n');
  await expect(section('Enlazan aquí').locator('.context')).toHaveCount(2);

  await section('Enlazan aquí').locator('.context').first().click();
  await expect(title()).toHaveText('Inicio');
  await expect(section('Enlaces salientes').getByRole('button')).toHaveText(['Plan', 'Nada']);
  await section('Enlaces salientes').getByRole('button', { name: 'Nada' }).click();
  await expect(title()).toHaveText('Nada');
});

test('autocompleta notas, aliases, encabezados y bloques', async () => {
  await openNote('Inicio');
  const options = page.locator('.cm-tooltip-autocomplete li');
  await append('[[Rut');
  await expect(options.first()).toContainText('Ruta');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await append(' [[Sue');
  await expect(options.first()).toContainText('Suelta');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await append(' [[Plan#');
  await expect(options).toHaveText(['Meta uno']);
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await append(' [[Plan#^');
  await expect(options).toHaveText(['b1']);
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => disk('Inicio.md'))
    .toContain('[[Plan|Ruta]] [[Suelta]] [[Plan#Meta uno]] [[Plan#^b1]]');
  await append('\n```\n[[Pl');
  await page.waitForTimeout(400);
  await expect(options).toHaveCount(0);
});
