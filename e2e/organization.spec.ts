import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

const FICHA = `---
# datos
título: Uno   # comentario
hecho: false
puntos: 3
fecha: 2024-01-02
tags:
  - viaje
  - viaje/asia
ver: "[[Dos]]"
autor: { nombre: Ana }
---
# Primero

texto #suelto

## Segundo

${'relleno\n\n'.repeat(60)}# Tercero

final
`;

const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const tabs = (): Locator => page.getByRole('tab');
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const read = (name: string): Promise<string> => readFile(join(vault, name), 'utf8');
const field = (name: string): Locator => page.getByLabel(name, { exact: true });
const property = (name: string): Locator => page.getByRole('group', { name, exact: true });
const editor = (): Locator => page.locator('.cm-content');

async function launch(): Promise<void> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  app = await electron.launch({ ...target, env: { ...env, GRAFO_USER_DATA: userData } });
  page = await app.firstWindow();
  await page.getByRole('button', { name: /^Bóveda/ }).click();
  await expect(row('Dos')).toBeVisible();
}

async function run(command: string): Promise<void> {
  await press('p');
  await page.keyboard.type(command);
  await expect(page.locator('.palette').getByRole('option').first()).toContainText(command);
  await page.keyboard.press('Enter');
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(join(vault, 'plantillas'), { recursive: true });
  await mkdir(userData);
  await writeFile(join(vault, 'Ficha.md'), FICHA);
  await writeFile(join(vault, 'Dos.md'), 'dos\n');
  await writeFile(
    join(vault, 'plantillas', 'Día.md'),
    '---\ntipo: diario\n---\n# {{title}}\n{{date:YYYY}} fin\n',
  );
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

test('editar propiedades conserva el resto del frontmatter', async () => {
  await row('Ficha').click();
  await expect(field('Valor de título')).toHaveValue('Uno');
  // El YAML no se ve, y lo complejo se enseña sin poder cambiarlo.
  await expect(editor()).not.toContainText('# datos');
  await expect(property('autor').locator('code')).toHaveText('{ nombre: Ana }');

  let expected = FICHA;
  const changes = async (before: string, after: string): Promise<void> => {
    expected = expected.replace(before, after);
    await expect.poll(() => read('Ficha.md')).toBe(expected);
  };
  await field('Valor de título').fill('Otro: nuevo');
  await page.keyboard.press('Enter');
  await changes('título: Uno   #', 'título: "Otro: nuevo"   #');
  await field('Valor de hecho').check();
  await changes('hecho: false', 'hecho: true');
  await field('Valor de puntos').fill('4.5');
  await page.keyboard.press('Tab');
  await changes('puntos: 3', 'puntos: 4.5');
  await field('Valor de fecha').fill('2025-12-31');
  await page.keyboard.press('Enter');
  await changes('2024-01-02', '2025-12-31');
  await field('Añadir a tags').fill('nuevo');
  await page.keyboard.press('Enter');
  await changes('  - viaje/asia\n', '  - viaje/asia\n  - nuevo\n');
  await button('Quitar «viaje»').click();
  await changes('  - viaje\n', '');
  await property('puntos').getByLabel('Tipo').selectOption('Texto');
  await changes('puntos: 4.5', 'puntos: "4.5"');

  // Una propiedad nueva: el nombre recibe el foco.
  await button('+ Añadir una propiedad').click();
  await expect(property('propiedad').getByLabel('Nombre de la propiedad')).toBeFocused();
  await page.keyboard.type('estado');
  await page.keyboard.press('Enter');
  await changes('Ana }\n', 'Ana }\nestado:\n');
  await property('estado').hover();
  await button('Quitar estado').click();
  await changes('estado:\n', '');

  // En modo lectura también se editan.
  await button('Lectura').click();
  await field('Valor de hecho').uncheck();
  await changes('hecho: true', 'hecho: false');
  await button('Abrir Dos').click();
  await expect(tabs()).toHaveText(['Dos']);
});

test('escribir en el texto no rompe las propiedades ocultas', async () => {
  await writeFile(join(vault, 'Corta.md'), '---\na: 1\n---');
  await row('Corta').click();
  await expect(field('Valor de a')).toBeVisible();
  await editor().focus();
  await page.keyboard.press('Backspace');
  await page.keyboard.type('hola');
  await page.keyboard.press('Enter');
  await page.keyboard.type('adiós');
  await expect.poll(() => read('Corta.md')).toBe('---\na: 1\n---\nhola\nadiós');
  await expect(page.locator('.cm-line')).toHaveText(['hola', 'adiós']);
  await press('a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect.poll(() => read('Corta.md')).toBe('---\na: 1\n---\n');
});

test('añade la primera propiedad a una nota y deja ver un YAML roto', async () => {
  await row('Dos').click();
  await expect(editor()).toContainText('dos');
  await run('Añadir una propiedad');
  await expect(property('propiedad').getByLabel('Nombre de la propiedad')).toBeFocused();
  await expect.poll(() => read('Dos.md')).toBe('---\npropiedad:\n---\ndos\n');
  await writeFile(join(vault, 'Rota.md'), '---\na: [\n---\nx\n');
  await row('Rota').click();
  await expect(editor()).toContainText('a: [');
  await button('Lectura').click();
  await expect(page.locator('.broken-properties')).toHaveText('a: [');
});

test('los tags se ven en árbol y llevan a la búsqueda', async () => {
  await button('Ver los tags').click();
  const panel = page.getByRole('region', { name: 'Tags' });
  await expect(panel.getByRole('listitem')).toHaveText(['suelto1', 'viaje1']);
  await button('Tags dentro de viaje').click();
  await panel.getByRole('button', { name: /^asia/ }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('tag:viaje/asia');
  await expect(page.locator('.found')).toHaveText(/^Ficha/);
});

test('el esquema va a cada sección y marca la que se ve', async () => {
  await row('Ficha').click();
  await run('Mostrar u ocultar el esquema');
  const outline = page.getByRole('complementary', { name: 'Esquema de la nota' });
  await expect(outline.getByRole('button')).toHaveText(['Primero', 'Segundo', 'Tercero']);
  await outline.getByRole('button', { name: 'Segundo' }).click();
  await expect(outline.locator('[aria-current]')).toHaveText('Segundo');
  await expect(editor().getByText('Segundo')).toBeInViewport();
  await button('Enlaces').click();
  await expect(outline).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Enlaces de la nota' })).toBeVisible();
});

test('la lista de acciones se actualiza si la nota acaba de abrirse después', async () => {
  await press('p');
  await page.keyboard.type('Añadir o quitar de los marcadores');
  await expect(page.getByText('No hay nada con ese nombre.')).toBeVisible();
  // La lista tapa el árbol: el clic llega como si la nota ya se estuviera abriendo.
  await row('Ficha').dispatchEvent('click');
  await expect(page.locator('.palette').getByRole('option')).toHaveCount(1);
});

test('los marcadores se ordenan, siguen los cambios de nombre y se recuerdan', async () => {
  const itemsOf = (): Locator =>
    page.getByRole('region', { name: 'Marcadores' }).locator('.side-item');
  await row('Ficha').click();
  await run('Añadir o quitar de los marcadores');
  await expect(itemsOf()).toHaveText(['Ficha']);
  await button('Ver notas y carpetas').click();
  await row('plantillas').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Añadir o quitar de los marcadores' }).click();
  await expect(itemsOf()).toHaveText(['Ficha', 'plantillas']);
  await itemsOf().nth(1).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(itemsOf()).toHaveText(['plantillas', 'Ficha']);

  await button('Ver notas y carpetas').click();
  await page.getByRole('tree').press('F2');
  await page.getByLabel('Nombre nuevo').fill('Carta');
  await page.keyboard.press('Enter');
  await button('Ver los marcadores').click();
  await expect(itemsOf()).toHaveText(['plantillas', 'Carta']);
  await app.close();

  await launch();
  await button('Ver los marcadores').click();
  await expect(itemsOf()).toHaveText(['plantillas', 'Carta']);
  // Lo que se mueve fuera de Grafo no se borra de la lista.
  await rename(join(vault, 'Carta.md'), join(folder, 'Carta.md'));
  await expect(itemsOf().nth(1)).toBeDisabled();
  await itemsOf().nth(0).click();
  await expect(row('Día')).toBeVisible();
});

test('la nota diaria usa su plantilla y no se vuelve a crear', async () => {
  await run('Configurar las notas diarias');
  const dialog = page.getByRole('dialog', { name: 'Notas diarias y plantillas' });
  await dialog.getByLabel('Carpeta', { exact: true }).fill('diario');
  await dialog.getByLabel('Formato de la fecha').fill('YYYY:MM');
  await expect(dialog.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await dialog.getByLabel('Formato de la fecha').fill('YYYY/[día] MM-DD');
  await dialog.getByLabel('Plantilla para las notas diarias').fill('plantillas/Día.md');
  await dialog.getByLabel('Carpeta de las plantillas').fill('plantillas');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toHaveCount(0);

  const now = new Date();
  const two = (value: number): string => String(value).padStart(2, '0');
  const name = `día ${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const file = `diario/${now.getFullYear()}/${name}.md`;
  await press('Shift+D');
  await expect(tabs()).toHaveText([name]);
  const created = `---\ntipo: diario\n---\n# ${name}\n${now.getFullYear()} fin\n`;
  expect(await read(file)).toBe(created);

  await row('Dos').click();
  await writeFile(join(vault, file), `${created}mío\n`);
  await press('Shift+D');
  await expect(editor()).toContainText('mío');
  expect(await read(file)).toBe(`${created}mío\n`);

  // Insertada en otra nota, sus propiedades van arriba y el texto, al cursor.
  await row('Dos').click();
  await expect(editor()).toHaveText('dos');
  await editor().focus();
  await press('End');
  await run('Insertar una plantilla');
  await page.getByRole('option', { name: /^Día/ }).click();
  await expect
    .poll(() => read('Dos.md'))
    .toBe(`---\ntipo: diario\n---\ndos\n# Dos\n${now.getFullYear()} fin\n`);
});
