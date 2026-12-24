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
let errors: string[];

const tabs = (): Locator => page.getByRole('tab');
const graph = (name: string): Locator => page.getByRole('region', { name, exact: true });
const count = (name = 'Grafo'): Locator => graph(name).getByRole('status');
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const openControls = (name = 'Grafo'): Promise<void> =>
  graph(name).getByRole('button', { name: 'Ajustes del grafo' }).click();

async function launch(): Promise<void> {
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
  await expect(row('Uno')).toBeVisible();
}

/** Lo que hay en el centro: con un solo nodo, ese nodo. */
async function clickCenter(name: string, options: Parameters<Locator['click']>[0] = {}) {
  // Espera a que las fuerzas lo dejen quieto y a que esté dibujado.
  await page.waitForTimeout(300);
  await graph(name).locator('.graph-canvas').click(options);
}

test.beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(join(vault, 'viajes'), { recursive: true });
  await mkdir(userData);
  await writeFile(join(vault, 'Uno.md'), 'a [[Dos]] y [[No existe]] #viaje\n');
  await writeFile(join(vault, 'Dos.md'), 'a [[Tres]] y ![[foto.png]]\n');
  await writeFile(join(vault, 'viajes', 'Tres.md'), 'tres #viaje/asia\n');
  await writeFile(join(vault, 'Sola.md'), 'sola\n');
  await writeFile(join(vault, 'foto.png'), '');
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
  // La política de seguridad no debe bloquear ni WebGL ni el hilo de las fuerzas.
  expect(errors).toEqual([]);
});

test('el grafo global refleja el índice y se filtra', async () => {
  await press('g');
  await expect(count()).toHaveText('4 nodos · 2 enlaces');
  await writeFile(join(vault, 'Sola.md'), 'ya no: [[Uno]]\n');
  await expect(count()).toHaveText('4 nodos · 3 enlaces');
  await writeFile(join(vault, 'Sola.md'), 'sola\n');
  await expect(count()).toHaveText('4 nodos · 2 enlaces');

  await openControls();
  await page.getByLabel('Notas sin enlaces').uncheck();
  await expect(count()).toHaveText('3 nodos · 2 enlaces');
  await page.getByLabel('Adjuntos').check();
  await expect(count()).toHaveText('4 nodos · 3 enlaces');
  await page.getByLabel('Notas sin enlaces').check();
  await page.getByLabel('Adjuntos').uncheck();
  await page.getByLabel('Tag', { exact: true }).fill('viaje');
  await expect(count()).toHaveText('2 nodos · 0 enlaces');
  await page.getByLabel('Carpeta', { exact: true }).fill('viajes');
  await expect(count()).toHaveText('1 nodo · 0 enlaces');
  await page.getByLabel('Tag', { exact: true }).fill('nada');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nada que mostrar con estos filtros.')).toBeVisible();
});

test('un clic abre la nota sin quitar el grafo', async () => {
  await press('g');
  await openControls();
  await page.getByLabel('Carpeta', { exact: true }).fill('viajes');
  await expect(count()).toHaveText('1 nodo · 0 enlaces');
  await openControls();
  await clickCenter('Grafo');
  await expect(tabs()).toHaveText(['Grafo', 'Tres']);
  await expect(page.locator('.cm-content')).toContainText('tres');

  await page.getByRole('tab', { name: 'Grafo' }).click();
  await clickCenter('Grafo', { modifiers: ['ControlOrMeta'] });
  await expect(tabs()).toHaveText(['Grafo', 'Tres', 'Tres']);
  // Pulsarlo otra vez desde otra pestaña lleva al que ya está abierto.
  await press('g');
  await expect(tabs().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs()).toHaveCount(3);
});

test('un nodo se arrastra sin abrir su nota', async () => {
  await press('g');
  await openControls();
  await page.getByLabel('Carpeta', { exact: true }).fill('viajes');
  await openControls();
  await page.waitForTimeout(300);
  const box = await graph('Grafo').locator('.graph-canvas').boundingBox();
  if (!box) throw new Error('El grafo no se ve');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const imageAt = (left: number, top: number): Promise<Buffer> =>
    page.screenshot({ clip: { x: left - 10, y: top - 10, width: 20, height: 20 } });
  // Si el cursor físico está sobre la ventana, el sistema intercala movimientos suyos en el
  // arrastre. Se descartan todos los eventos del sistema y se envían los del test al lienzo.
  await page.evaluate(`
    for (const type of ['move', 'down', 'up', 'over', 'out', 'enter', 'leave']) {
      const ignoreSystem = (event) => { if (event.isTrusted) event.stopImmediatePropagation(); };
      window.addEventListener('pointer' + type, ignoreSystem, { capture: true });
    }`);
  const send = (type: string, left: number, top: number): Promise<void> =>
    page.evaluate(`
      document.elementFromPoint(${left}, ${top}).dispatchEvent(new PointerEvent('${type}', {
        pointerType: 'mouse',
        clientX: ${left}, clientY: ${top}, bubbles: true, cancelable: true, view: window,
      }))`);
  const empty = await imageAt(x - 150, y - 80);
  const isEmpty = async (left: number, top: number): Promise<boolean> =>
    (await imageAt(left, top)).equals(empty);
  await expect.poll(() => isEmpty(x, y)).toBe(false);
  await send('pointerdown', x, y);
  // El arrastre cuenta desde el primer movimiento, no desde la pulsación.
  for (const part of [0.01, 0.5, 1]) await send('pointermove', x + 150 * part, y + 80 * part);
  // Mientras se sujeta, sigue al ratón.
  await expect.poll(() => isEmpty(x + 150, y + 80)).toBe(false);
  await expect.poll(() => isEmpty(x, y)).toBe(true);
  await send('pointerup', x + 150, y + 80);
  // Al soltarlo, las fuerzas se lo llevan hacia el centro.
  await expect.poll(() => isEmpty(x + 150, y + 80)).toBe(true);
  await expect(tabs()).toHaveText(['Grafo']);
});

test('el grafo local sigue a la nota activa', async () => {
  await row('Uno').click();
  await press('Shift+g');
  const local = 'Grafo local';
  await expect(count(local)).toHaveText('2 nodos · 1 enlace');
  await openControls(local);
  await page.getByLabel('Saltos desde la nota').fill('2');
  await expect(count(local)).toHaveText('3 nodos · 2 enlaces');
  await openControls(local);

  await row('Sola').click();
  await expect(tabs()).toHaveText(['Sola', local]);
  await expect(count(local)).toHaveText('1 nodo · 0 enlaces');
  await row('Dos').click();
  await expect(count(local)).toHaveText('3 nodos · 2 enlaces');
  // Pulsar en el propio grafo no cambia de nota.
  await graph(local)
    .locator('.graph-canvas')
    .click({ position: { x: 5, y: 60 } });
  await expect(count(local)).toHaveText('3 nodos · 2 enlaces');
});

test('recuerda los ajustes y la pestaña al reiniciar', async () => {
  await press('g');
  await openControls();
  await page.getByLabel('Notas sin enlaces').uncheck();
  await page.getByRole('button', { name: 'Añadir un color' }).click();
  await page.getByLabel('Tag o carpeta').fill('viaje');
  await page.getByLabel('Largo de los enlaces').fill('100');
  await page.getByLabel('Color', { exact: true }).fill('#112233');
  await app.close();

  await launch();
  await expect(tabs()).toHaveText(['Grafo']);
  await expect(count()).toHaveText('3 nodos · 2 enlaces');
  await openControls();
  await expect(page.getByLabel('Tag o carpeta')).toHaveValue('viaje');
  await expect(page.getByLabel('Color', { exact: true })).toHaveValue('#112233');
  await expect(page.getByLabel('Largo de los enlaces')).toHaveValue('100');
  await page.getByRole('button', { name: 'Restablecer las fuerzas' }).click();
  await expect(page.getByLabel('Largo de los enlaces')).toHaveValue('40');
  await page.getByRole('button', { name: 'Quitar este color' }).click();
  await expect(page.getByLabel('Tag o carpeta')).toHaveCount(0);
  expect(await readFile(join(vault, 'Uno.md'), 'utf8')).toBe('a [[Dos]] y [[No existe]] #viaje\n');
});
