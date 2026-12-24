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

const MAPA = `{
\t"nodes":[
\t\t{"id":"t","type":"text","text":"**Idea** y [[Dos]]","x":0,"y":0,"width":250,"height":100,"propio":{"z":1}},
\t\t{"id":"n","type":"file","file":"ideas/Uno.md","x":400,"y":0,"width":300,"height":200},
\t\t{"id":"w","type":"link","url":"https://example.com/a","x":0,"y":300,"width":250,"height":90},
\t\t{"id":"r","type":"futuro","x":400,"y":300,"width":200,"height":90,"dato":[1,2]}
\t],
\t"edges":[
\t\t{"id":"e","fromNode":"t","fromSide":"right","toNode":"n","toSide":"left","label":"lleva a"}
\t],
\t"metadata":{"version":"1.0"}
}`;

const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const tabs = (): Locator => page.getByRole('tab');
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const read = (name: string): Promise<string> => readFile(join(vault, name), 'utf8');
const board = (): Locator => page.locator('.canvas-board');
const card = (name: string): Locator => board().getByRole('group', { name, exact: true });

interface Saved {
  nodes: Record<string, unknown>[];
  edges?: Record<string, unknown>[];
}
/** Recién creado, el archivo está vacío hasta el primer guardado. */
const saved = async (name: string): Promise<Saved> => ({
  nodes: [],
  ...(JSON.parse(await read(name)) as Partial<Saved>),
});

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

async function centerOf(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (!box) throw new Error('No se ve');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Arrastra desde un punto, en píxeles de la pantalla. */
async function drag(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(join(vault, 'ideas'), { recursive: true });
  await mkdir(userData);
  await writeFile(join(vault, 'Mapa.canvas'), MAPA);
  await writeFile(join(vault, 'Dos.md'), 'texto dos\n');
  await writeFile(join(vault, 'ideas', 'Uno.md'), '# Uno\n\ntexto uno\n');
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

test('abre un canvas existente y guarda los cambios sin perder datos', async () => {
  await row('Mapa').click();
  await expect(card('Uno')).toContainText('texto uno');
  await expect(card('**Idea** y [[Dos]]').locator('strong')).toHaveText('Idea');
  await expect(board().locator('.edge-label')).toHaveText('lleva a');
  await expect(card('Elemento de otra aplicación')).toBeVisible();
  // Abrirlo no lo cambia.
  expect(await read('Mapa.canvas')).toBe(MAPA);

  const from = await centerOf(card('example.com'));
  await drag({ x: from.x, y: from.y + 20 }, { x: from.x + 40, y: from.y + 60 });
  await expect.poll(() => read('Mapa.canvas')).not.toBe(MAPA);
  const { nodes } = await saved('Mapa.canvas');
  const moved = nodes.find(({ id }) => id === 'w');
  expect(Number(moved?.['x'])).toBeGreaterThan(20);
  const back = (await read('Mapa.canvas')).replace(
    `"x":${String(moved?.['x'])},"y":${String(moved?.['y'])}`,
    '"x":0,"y":300',
  );
  expect(back).toBe(MAPA);

  await press('z');
  await expect.poll(() => read('Mapa.canvas')).toBe(MAPA);
  // Los enlaces de las tarjetas funcionan.
  await card('**Idea** y [[Dos]]').getByText('Dos').click();
  await expect(tabs()).toHaveText(['Dos']);
  await button('Atrás').click();
  await expect(card('Uno')).toBeVisible();
});

test('crea un canvas con tarjetas, conexiones y grupos', async () => {
  await run('Canvas nuevo');
  await page.getByLabel('Nombre nuevo').fill('Plan');
  await page.keyboard.press('Enter');
  await expect(tabs()).toHaveText(['Plan']);
  const area = await board().boundingBox();
  if (!area) throw new Error('No se ve el canvas');

  await page.mouse.dblclick(area.x + 180, area.y + 120);
  await page.keyboard.type('Primera');
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(area.x + 560, area.y + 320);
  await page.keyboard.type('Segunda');
  await page.keyboard.press('Escape');
  await expect(card('Segunda')).toBeVisible();

  const start = await card('Primera').boundingBox();
  if (!start) throw new Error('No se ve');
  await card('Primera').hover();
  await drag(
    { x: start.x + start.width, y: start.y + start.height / 2 },
    await centerOf(card('Segunda')),
  );
  const edge = page.getByRole('button', { name: 'Conexión de Primera a Segunda' });
  await expect(edge).toHaveAttribute('aria-pressed', 'true');
  await button('Rojo').click();
  await button('Flecha al principio').click();
  await button('Editar').click();
  await page.keyboard.type('va a');
  await page.keyboard.press('Enter');

  await press('a');
  await button('Añadir un grupo').click();
  await page.keyboard.type('Todo');
  await page.keyboard.press('Enter');
  await expect(card('Todo')).toBeVisible();
  await expect
    .poll(async () => {
      const { nodes, edges = [] } = await saved('Plan.canvas');
      return [nodes.map(({ text, label }) => text ?? label), edges[0]];
    })
    .toEqual([
      ['Todo', 'Primera', 'Segunda'],
      expect.objectContaining({ fromSide: 'right', fromEnd: 'arrow', color: '1', label: 'va a' }),
    ]);

  // Mover el grupo mueve lo que tiene dentro.
  const before = await saved('Plan.canvas');
  await board().focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await saved('Plan.canvas')).nodes.map(({ x }) => Number(x)))
    .toEqual(before.nodes.map(({ x }) => Number(x) + 10));

  await card('Segunda').click();
  await page.keyboard.press('Delete');
  await expect(card('Segunda')).toHaveCount(0);
  await expect(edge).toHaveCount(0);
  await press('z');
  await expect(edge).toBeVisible();
});

test('las notas del árbol se arrastran al canvas y siguen los cambios de nombre', async () => {
  await row('Mapa').click();
  await expect(card('Uno')).toBeVisible();
  // Con un solo salto del ratón, a veces el navegador no empieza el arrastre.
  await row('Dos').dragTo(board(), { targetPosition: { x: 120, y: 420 }, steps: 10 });
  await expect(card('Dos')).toContainText('texto dos');
  await button('Añadir una nota o un archivo').click();
  await page.keyboard.type('Uno');
  await page.keyboard.press('Enter');
  await expect(card('Uno')).toHaveCount(2);

  await row('Dos').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre nuevo').fill('Tres');
  await page.keyboard.press('Enter');
  await expect(card('Tres')).toContainText('texto dos');
  await expect(card('**Idea** y [[Tres]]')).toBeVisible();
  await expect.poll(() => read('Mapa.canvas')).toContain('"file":"Tres.md"');
  await button('Deshacer').first().click();
  await expect.poll(() => read('Mapa.canvas')).toContain('"file":"Dos.md"');
});

test('un canvas dañado se muestra y no se toca', async () => {
  await writeFile(join(vault, 'Roto.canvas'), '{"nodes": [');
  await row('Roto').click();
  await expect(page.getByRole('alert')).toContainText('no es un canvas válido');
  await expect(page.locator('.canvas-damaged pre')).toHaveText('{"nodes": [');
  await press('s');
  expect(await read('Roto.canvas')).toBe('{"nodes": [');
  // Al corregirlo fuera, se abre solo.
  await writeFile(join(vault, 'Roto.canvas'), MAPA);
  await expect(card('Uno')).toBeVisible();
});

test('se ve igual en dos paneles, sigue los cambios del disco y se recupera', async () => {
  await row('Mapa').click();
  await expect(card('Uno')).toBeVisible();
  await run('Dividir a la derecha');
  await expect(board()).toHaveCount(2);
  const [left, right] = [board().first(), board().last()];
  await right.getByRole('group', { name: 'example.com', exact: true }).click();
  await page.keyboard.press('Delete');
  await expect(left.getByRole('group', { name: 'example.com' })).toHaveCount(0);
  await expect.poll(() => read('Mapa.canvas')).not.toContain('example.com');

  await writeFile(join(vault, 'Mapa.canvas'), MAPA.replace('**Idea**', 'Cambio'));
  await expect(card('Cambio y [[Dos]]')).toHaveCount(2);
  await app.close();

  await launch();
  await expect(tabs()).toHaveText(['Mapa', 'Mapa']);
  await expect(card('Cambio y [[Dos]]')).toHaveCount(2);
});
