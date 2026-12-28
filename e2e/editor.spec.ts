import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
let editor: Locator;

const disk = (path: string): Promise<string> => readFile(join(vault, path), 'utf8');
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const button = (name: string): Locator => page.getByRole('button', { name, exact: true });

async function openNote(name: string): Promise<void> {
  await row(name).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();
}

/** Escribe al final de la nota abierta. */
async function append(text: string): Promise<void> {
  await editor.click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await page.keyboard.type(text);
}

/** Provoca un conflicto: cambia el archivo con lo escrito todavía sin guardar. */
async function makeConflict(): Promise<void> {
  await append(' mío');
  await writeFile(join(vault, 'Inicio.md'), 'externo');
  await expect(page.getByRole('alert')).toContainText('ha cambiado en el disco');
}

/** Contesta a los diálogos nativos con el botón indicado. */
async function answerDialogs(response: number): Promise<void> {
  await app.evaluate(({ dialog }, answer) => {
    dialog.showMessageBox = () => Promise.resolve({ response: answer, checkboxChecked: false });
  }, response);
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  await mkdir(join(vault, 'ideas'), { recursive: true });
  await writeFile(join(vault, 'Inicio.md'), 'uno');
  await writeFile(join(vault, 'Otra.md'), 'otra\r\nlínea\r\n');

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
  editor = page.getByRole('textbox', { name: /^Contenido de/ });
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(row('Inicio')).toBeVisible();
});

test.afterEach(async () => {
  // Con un conflicto abierto, cerrar pregunta: 1 es "Cerrar sin guardar". Si el test ya ha
  // cerrado la aplicación, no queda nada que contestar.
  await answerDialogs(1).catch(() => undefined);
  await app.close().catch(() => undefined);
  await rm(folder, { recursive: true, force: true });
});

test('autoguarda y conserva los saltos de línea del archivo', async () => {
  await openNote('Otra');
  await append('fin');
  await expect.poll(() => disk('Otra.md')).toBe('otra\r\nlínea\r\nfin');
  await expect(page.getByText('Guardada')).toBeVisible();
});

test('guarda al cambiar de nota y al cerrar la ventana', async () => {
  await openNote('Inicio');
  await append(' dos');
  await openNote('Otra');
  expect(await disk('Inicio.md')).toBe('uno dos');
  await append('fin');
  await app.close();
  expect(await disk('Otra.md')).toBe('otra\r\nlínea\r\nfin');
});

test('recarga la nota y el árbol cuando cambian fuera', async () => {
  await openNote('Inicio');
  await writeFile(join(vault, 'Inicio.md'), 'desde fuera');
  await expect(editor).toHaveText('desde fuera');
  await writeFile(join(vault, 'Nueva.md'), '');
  await expect(row('Nueva')).toBeVisible();
  await rm(join(vault, 'Inicio.md'));
  await expect(row('Inicio')).toBeHidden();
  await expect(page.getByText('Elige una nota para empezar a escribir.')).toBeVisible();
});

test('en un conflicto no escribe hasta que se elige conservar la propia', async () => {
  await openNote('Inicio');
  await makeConflict();
  // Cambiar de nota perdería los cambios: se queda donde está.
  await row('Otra').click();
  await expect(page.getByRole('heading', { name: 'Inicio', level: 2 })).toBeVisible();
  expect(await disk('Inicio.md')).toBe('externo');
  await button('Conservar mi versión').click();
  await expect.poll(() => disk('Inicio.md')).toBe('uno mío');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('en un conflicto puede cargar la del disco o guardar una copia', async () => {
  await openNote('Inicio');
  await makeConflict();
  await button('Guardar la mía como copia').click();
  await expect(editor).toHaveText('externo');
  expect(await disk('Inicio (copia).md')).toBe('uno mío');
  await expect(row('Inicio (copia)')).toBeVisible();

  await append(' más');
  await writeFile(join(vault, 'Inicio.md'), 'externo 2');
  await button('Cargar la del disco').click();
  await expect(editor).toHaveText('externo 2');
  expect(await disk('Inicio.md')).toBe('externo 2');
});

test('no cierra con un conflicto si el usuario cancela', async () => {
  await openNote('Inicio');
  await makeConflict();
  await answerDialogs(0);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
  await expect(page.getByRole('alert')).toContainText('ha cambiado en el disco');
  await expect(editor).toHaveText('uno mío');
});

test('crea una nota, le pone nombre y la renombra mientras se edita', async () => {
  await button('Nota nueva').click();
  await page.getByLabel('Nombre nuevo').fill('Diario');
  await page.keyboard.press('Enter');
  await openNote('Diario');
  await append('hola');
  await row('Diario').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre nuevo').fill('Cuaderno');
  await page.keyboard.press('Enter');
  await append(' más');
  // `expect.poll` no reintenta si la lectura falla, y el archivo tarda en aparecer con ese nombre.
  await expect(async () => {
    expect(await disk('Cuaderno.md')).toBe('hola más');
  }).toPass({ timeout: 15_000 });
  await expect(access(join(vault, 'Diario.md'))).rejects.toThrow();
});

test('no renombra encima de otra nota', async () => {
  await row('Inicio').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre nuevo').fill('Otra');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Ya hay un elemento con ese nombre');
  expect(await disk('Otra.md')).toBe('otra\r\nlínea\r\n');
});

test('mueve la nota abierta arrastrándola a una carpeta', async () => {
  await openNote('Inicio');
  await row('Inicio').dragTo(row('ideas'));
  await expect.poll(() => readdir(join(vault, 'ideas'))).toEqual(['Inicio.md']);
  await append(' dos');
  await expect.poll(() => disk('ideas/Inicio.md')).toBe('uno dos');
  expect((await readdir(vault)).sort()).toEqual(['Otra.md', 'ideas']);
});

test('pide confirmación antes de mover a la papelera', async () => {
  await openNote('Inicio');
  // El test no debe dejar archivos en la papelera real.
  await app.evaluate(({ shell }) => {
    const { rename } = process.getBuiltinModule('node:fs/promises');
    shell.trashItem = (path) => rename(path, `${path}.papelera`);
  });
  await answerDialogs(1);
  await row('Inicio').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Mover a la papelera' }).click();
  await expect(page.getByRole('menu')).toBeHidden();
  expect(await disk('Inicio.md')).toBe('uno');
  await answerDialogs(0);
  await row('Inicio').click();
  await page.keyboard.press('Delete');
  await expect(row('Inicio')).toBeHidden();
  await expect(page.getByText('Elige una nota para empezar a escribir.')).toBeVisible();
});

test('se maneja con el teclado y solo pinta las filas visibles', async () => {
  await Promise.all(
    Array.from({ length: 2_000 }, (_, index) =>
      writeFile(join(vault, 'ideas', `n${index}.md`), `nota ${index}`),
    ),
  );
  await expect(page.getByText('2002 notas')).toBeVisible();
  await page.getByRole('tree').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(row('n0')).toBeVisible();
  expect(await page.getByRole('treeitem').count()).toBeLessThan(80);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(editor).toHaveText('nota 1999');
});
