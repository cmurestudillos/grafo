import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

const tabs = (): Locator => page.getByRole('tab');
const pane = (name: string): Locator => page.getByRole('group', { name: `Panel de ${name}` });
const editorOf = (name: string): Locator => pane(name).locator('.cm-content');
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const read = (name: string): Promise<string> => readFile(join(vault, name), 'utf8');
const back = (): Locator => page.getByRole('button', { name: 'Atrás' });
const forward = (): Locator => page.getByRole('button', { name: 'Adelante' });

async function launch(): Promise<void> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  app = await electron.launch({ ...target, env: { ...env, GRAFO_USER_DATA: userData } });
  page = await app.firstWindow();
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(row('Uno')).toBeVisible();
}

async function run(command: string): Promise<void> {
  await press('p');
  await page.keyboard.type(command);
  await expect(page.getByRole('option').first()).toContainText(command);
  await page.keyboard.press('Enter');
}

/** Arrastra una pestaña hasta un punto, en partes del elemento de destino. */
async function dragTab(name: string, target: Locator, x: number, y: number): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error('El destino no se ve');
  await page.getByRole('tab', { name, exact: true }).first().hover();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(50);
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(vault);
  await mkdir(userData);
  await writeFile(join(vault, 'Uno.md'), 'texto uno, ver [[Dos]]\n');
  await writeFile(join(vault, 'Dos.md'), 'texto dos\n');
  const lines = Array.from({ length: 200 }, (_line, index) => `línea ${index + 1}`);
  await writeFile(join(vault, 'Larga.md'), lines.join('\n\n'));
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

test('abre, recorre y cierra pestañas', async () => {
  await row('Uno').click();
  await row('Dos').click();
  await expect(tabs()).toHaveText(['Dos']);
  await row('Uno').click({ modifiers: ['ControlOrMeta'] });
  await expect(tabs()).toHaveText(['Dos', 'Uno']);
  await editorOf('Uno').getByText('Dos').click({ button: 'middle' });
  await expect(tabs()).toHaveText(['Dos', 'Uno', 'Dos']);

  await page.keyboard.press('Control+Tab');
  await expect(tabs().nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+Shift+Tab');
  await expect(tabs().nth(2)).toHaveAttribute('aria-selected', 'true');

  await press('w');
  await expect(tabs()).toHaveText(['Dos', 'Uno']);
  await tabs().nth(0).click({ button: 'middle' });
  await expect(tabs()).toHaveText(['Uno']);
  await press('t');
  await expect(tabs()).toHaveText(['Uno', 'Pestaña nueva']);
  await row('Larga').click();
  await expect(tabs()).toHaveText(['Uno', 'Larga']);
  await page.getByRole('button', { name: 'Cerrar Larga' }).click();
  await page.getByRole('button', { name: 'Cerrar Uno' }).click();
  await expect(tabs()).toHaveCount(0);
  await expect(page.locator('.no-note')).toBeVisible();

  // El menú no debe quedarse con la combinación que cierra la pestaña.
  const accelerators = await app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items ?? []).flatMap(({ submenu }) =>
      (submenu?.items ?? []).map((item) => item.accelerator),
    ),
  );
  expect(accelerators).toContain('Shift+CommandOrControl+W');
  expect(accelerators.filter((keys) => /^(Cmd|C\w+Or\w+)\+W$/i.test(keys ?? ''))).toEqual([]);
});

test('al cambiar de pestaña conserva la posición y se puede deshacer', async () => {
  await row('Uno').click();
  await editorOf('Uno').click();
  await press('ArrowUp');
  await page.keyboard.type('nuevo ');
  await row('Larga').click({ modifiers: ['ControlOrMeta'] });
  await editorOf('Larga').hover();
  await page.mouse.wheel(0, 2500);
  const firstLine = editorOf('Larga').getByText(/^línea 1$/);
  await expect(firstLine).not.toBeInViewport();

  await tabs().nth(0).click();
  await expect.poll(() => read('Uno.md')).toContain('nuevo texto uno');
  await editorOf('Uno').click();
  await press('z');
  await expect(editorOf('Uno')).not.toContainText('nuevo');
  await expect.poll(() => read('Uno.md')).toBe('texto uno, ver [[Dos]]\n');

  await tabs().nth(1).click();
  await expect(firstLine).not.toBeInViewport();
});

test('la misma nota en dos paneles va sincronizada', async () => {
  await row('Dos').click();
  await run('Dividir a la derecha');
  await expect(editorOf('Dos')).toHaveCount(2);
  const [left, right] = [editorOf('Dos').first(), editorOf('Dos').last()];
  await expect(page.locator('.pane.focused .cm-content')).toBeFocused();

  await left.click();
  await press('ArrowUp');
  await page.keyboard.type('A');
  await expect(right).toContainText('Atexto dos');
  await right.click();
  await press('ArrowDown');
  await page.keyboard.type('B');
  await expect(left).toContainText('B');
  // Deshacer solo afecta a lo escrito en ese panel.
  await press('z');
  await expect(left).not.toContainText('B');
  await expect(left).toContainText('Atexto dos');
  await expect.poll(() => read('Dos.md')).toBe('Atexto dos\n');

  // Un cambio externo llega a los dos, sin conflicto.
  await writeFile(join(vault, 'Dos.md'), 'desde fuera\n');
  await expect(left).toContainText('desde fuera');
  await expect(right).toContainText('desde fuera');

  await page.locator('.pane.focused').getByRole('button', { name: 'Lectura' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.locator('.pane:not(.focused) .cm-content').click();
  await page.keyboard.type('C');
  await expect(page.getByRole('article')).toContainText('C');
  expect(await readdir(vault)).toHaveLength(3);
});

test('las pestañas se arrastran para ordenarlas y dividir', async () => {
  await row('Uno').click();
  await row('Dos').click({ modifiers: ['ControlOrMeta'] });
  await expect(tabs()).toHaveText(['Uno', 'Dos']);
  await dragTab('Dos', tabs().first(), 0.1, 0.5);
  await expect(tabs()).toHaveText(['Dos', 'Uno']);

  await dragTab('Dos', pane('Dos').locator('.pane-body'), 0.95, 0.5);
  await expect(pane('Uno')).toBeVisible();
  await expect(pane('Dos')).toBeVisible();
  const uno = await pane('Uno').boundingBox();
  const dos = await pane('Dos').boundingBox();
  expect(dos?.x).toBeCloseTo((uno?.x ?? 0) + (uno?.width ?? 0), 0);

  const divider = page.getByRole('separator');
  await divider.hover();
  await page.mouse.down();
  await page.mouse.move((dos?.x ?? 0) - 100, 300, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await pane('Dos').boundingBox())?.width ?? 0))
    .toBeGreaterThan((dos?.width ?? 0) + 90);

  await dragTab('Dos', pane('Uno').locator('.pane-body'), 0.5, 0.5);
  await expect(tabs()).toHaveText(['Uno', 'Dos']);
  await expect(divider).toHaveCount(0);
});

test('el historial va atrás y adelante, sigue los nombres y salta lo borrado', async () => {
  await row('Uno').click();
  await row('Dos').click();
  await row('Larga').click();
  await expect(forward()).toBeDisabled();
  await back().click();
  await expect(tabs()).toHaveText(['Dos']);
  await back().click();
  await expect(tabs()).toHaveText(['Uno']);
  await expect(back()).toBeDisabled();

  await run('Cambiar nombre');
  await page.getByLabel('Nombre nuevo').fill('Primera');
  await page.keyboard.press('Enter');
  await expect(tabs()).toHaveText(['Primera']);
  await rm(join(vault, 'Dos.md'));
  await expect(row('Dos')).toHaveCount(0);
  await forward().click();
  await expect(tabs()).toHaveText(['Larga']);
  await back().click();
  await expect(tabs()).toHaveText(['Primera']);

  await rename(join(vault, 'Primera.md'), join(folder, 'Primera.md'));
  await expect(tabs()).toHaveCount(0);
});

test('renombrar una carpeta conserva sus notas abiertas y lo que falta por guardar', async () => {
  await mkdir(join(vault, 'viajes'));
  await writeFile(join(vault, 'viajes', 'Roma.md'), 'roma\n');
  await writeFile(join(vault, 'viajes', 'Lima.md'), 'lima\n');
  await row('viajes').click();
  await row('Roma').click();
  await run('Dividir a la derecha');
  await row('Lima').click();
  await editorOf('Lima').click();
  await page.keyboard.type('L');
  await editorOf('Roma').click();
  await page.keyboard.type('R');
  await row('viajes').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre nuevo').fill('destinos');
  await page.keyboard.press('Enter');
  await expect(row('destinos')).toBeVisible();
  await expect(tabs()).toHaveText(['Roma', 'Lima']);
  await editorOf('Lima').click();
  await page.keyboard.type('M');
  await expect.poll(() => read('destinos/Lima.md')).toMatch(/^(?=.*L)(?=.*M)/s);
  await expect.poll(() => read('destinos/Roma.md')).toContain('R');
  expect(await readdir(vault)).not.toContain('viajes');
});

test('una pestaña que no se puede guardar no se cierra', async () => {
  await row('Uno').click();
  await editorOf('Uno').click();
  await page.keyboard.type('mío');
  await writeFile(join(vault, 'Uno.md'), 'ajeno\n');
  await expect(page.getByRole('alert')).toBeVisible();
  await press('w');
  await row('Dos').click();
  await expect(tabs()).toHaveText(['Uno']);
  await row('Dos').click({ modifiers: ['ControlOrMeta'] });
  await expect(tabs()).toHaveText(['Uno', 'Dos']);
  await expect(page.locator('.tab .problem')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar Uno' }).click();
  await expect(tabs().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(editorOf('Uno')).toContainText('mío');
  await page.getByRole('button', { name: 'Conservar mi versión' }).click();
  await expect.poll(() => read('Uno.md')).toContain('mío');
  await press('w');
  await expect(tabs()).toHaveText(['Dos']);
});

test('al reiniciar recupera la disposición', async () => {
  await row('Uno').click();
  await row('Dos').click();
  await row('Larga').click({ modifiers: ['ControlOrMeta'] });
  await run('Dividir hacia abajo');
  await expect(tabs()).toHaveText(['Dos', 'Larga', 'Larga']);
  await page.locator('.pane.focused').getByRole('button', { name: 'Lectura' }).click();
  await page.locator('.pane:not(.focused) .cm-content').hover();
  await page.mouse.wheel(0, 3000);
  await expect(page.locator('.pane:not(.focused)').getByText(/^línea 1$/)).not.toBeInViewport();
  await page.waitForTimeout(400);
  await app.close();
  await rm(join(vault, 'Uno.md'));
  await writeFile(join(vault, 'Uno.md'), 'otra vez\n');

  await launch();
  await expect(tabs()).toHaveText(['Dos', 'Larga', 'Larga']);
  await expect(page.locator('.pane.focused').getByRole('article')).toBeVisible();
  await expect(page.locator('.pane:not(.focused) .cm-content')).toBeVisible();
  await expect(page.locator('.pane:not(.focused)').getByText(/^línea 1$/)).not.toBeInViewport();
  await tabs().nth(0).click();
  await expect(back().first()).toBeEnabled();
  await app.close();

  // Una nota borrada desaparece de la disposición; un archivo dañado no impide abrir.
  await rm(join(vault, 'Larga.md'));
  await launch();
  await expect(tabs()).toHaveText(['Dos']);
  await app.close();
  const [file] = await readdir(join(userData, 'layouts'));
  await writeFile(join(userData, 'layouts', file ?? ''), '{');
  await launch();
  await expect(tabs()).toHaveCount(0);
});
