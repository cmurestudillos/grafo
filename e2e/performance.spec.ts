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

/** Por encima del tamaño a partir del cual la nota se interpreta aparte y se pinta por tramos. */
const HUGE = Array.from({ length: 3_000 }, (_, index) =>
  [
    ...(index % 100 === 0 ? [`## Sección ${index / 100}`] : []),
    `| a | b |\n| - | - |\n| ${index} | tabla |`,
    `Fórmula ${index}: $x^2 + ${index}$ y texto.`,
  ].join('\n\n'),
).join('\n\n');

let folder: string;
let app: ElectronApplication;
let page: Page;
let errors: string[];

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  const vault = join(folder, 'Bóveda');
  const userData = join(folder, 'user-data');
  await mkdir(vault);
  await mkdir(userData);
  await writeFile(join(vault, 'Enorme.md'), HUGE);
  await writeFile(join(vault, 'Inicio.md'), 'Ir a [[Enorme#Sección 28]] y [[Enorme]].');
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
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await page.getByRole('treeitem', { name: 'Inicio' }).click();
  await page.getByRole('button', { name: 'Lectura', exact: true }).click();
});

test.afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

const heading = (name: string) => page.getByRole('heading', { name, exact: true });
const mode = (name: string) => page.getByRole('button', { name, exact: true }).click();

test('una nota enorme se ve entera en lectura', async () => {
  await page.locator('.reading').getByText('Enorme', { exact: true }).click();
  await expect(heading('Sección 0')).toBeInViewport();
  await expect(page.locator('.reading .katex').first()).toBeVisible();
  await expect(page.locator('.reading table')).toHaveCount(3_000, { timeout: 15_000 });
  await expect(page.locator('.reading .markdown')).toHaveAttribute('aria-busy', 'false');
  expect(errors).toEqual([]);
});

test('un enlace a una sección lejana llega a ella, y la posición se conserva', async () => {
  await page
    .locator('.reading')
    .getByText(/Sección 28/)
    .click();
  await expect(heading('Sección 28')).toBeInViewport({ timeout: 15_000 });
  await expect(page.locator('.reading table')).toHaveCount(3_000, { timeout: 15_000 });
  await expect(heading('Sección 28')).toBeInViewport();

  await mode('Fuente');
  await expect(page.locator('.cm-content').getByText('## Sección 28')).toBeInViewport();
  await mode('Lectura');
  await expect(heading('Sección 28')).toBeInViewport({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
