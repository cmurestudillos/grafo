import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
let server: Server;
let requests: string[];

const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
const row = (name: string): Locator => page.getByRole('treeitem', { name, exact: true });
const press = (keys: string): Promise<void> => page.keyboard.press(`ControlOrMeta+${keys}`);
const read = (name: string): Promise<string> => readFile(join(vault, name), 'utf8');
const pluginFolder = (id: string): string => join(vault, '.grafo', 'plugins', id);

async function writePlugin(id: string, code: string, permissions: string[] = []): Promise<void> {
  await mkdir(pluginFolder(id), { recursive: true });
  const manifest = { name: id, version: '1', permissions };
  await writeFile(join(pluginFolder(id), 'manifest.json'), JSON.stringify(manifest));
  await writeFile(join(pluginFolder(id), 'main.js'), code);
}

async function openPlugins(): Promise<void> {
  await press(',');
  await button('Plugins').click();
}

async function enable(name: string): Promise<void> {
  await openPlugins();
  await button(`Activar ${name}`).click();
  await expect(button(`Desactivar ${name}`)).toBeVisible();
  await page.keyboard.press('Escape');
}

async function run(command: string): Promise<void> {
  await expect(async () => {
    await press('p');
    await page.keyboard.type(command);
    const first = page.locator('.palette').getByRole('option').first();
    await expect(first)
      .toContainText(command, { timeout: 500 })
      .catch(async (error: unknown) => {
        await page.keyboard.press('Escape');
        throw error;
      });
  }).toPass();
  await page.keyboard.press('Enter');
}

test.beforeEach(async () => {
  requests = [];
  server = createServer((request, response) => {
    requests.push(request.url ?? '');
    response.end('x');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  userData = join(folder, 'user-data');
  await mkdir(vault);
  await mkdir(userData);
  await writeFile(join(vault, 'Uno.md'), '# Hola\n\ntres palabras más y [[Dos]]\n');
  await writeFile(join(vault, 'Dos.md'), 'secreto\n');
  await cp('examples/plugins/ejemplo', pluginFolder('ejemplo'), { recursive: true });
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      language: 'es',
      editorMode: 'reading',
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
  await expect(row('Uno')).toBeVisible();
});

test.afterEach(async () => {
  await app.close();
  server.close();
  await rm(folder, { recursive: true, force: true });
});

test('el de ejemplo añade un comando, una vista y un post-procesador', async () => {
  await row('Uno').click();
  const note = page.locator('.reading .markdown');
  await expect(note).toContainText('tres palabras');
  // Nada se ejecuta sin activarlo.
  await expect(page.locator('iframe')).toHaveCount(0);

  await openPlugins();
  const item = page.getByRole('listitem', { name: 'Ejemplo' });
  await expect(item).toContainText('Leer todas las notas de la bóveda');
  await page.keyboard.press('Escape');
  await enable('Ejemplo');

  await expect(note).toContainText('Lectura: 1 min');
  await run('Contar las palabras');
  await expect(page.getByRole('status').first()).toContainText('Ejemplo: 6 palabras');

  await button('Estadísticas').click();
  const view = page.frameLocator('iframe');
  await expect(view.locator('body')).toContainText('Notas en la bóveda: 2');
  await expect(view.locator('body')).toContainText('Palabras en Uno.md: 6');
  // Los enlaces siguen funcionando después de pasar por el plugin.
  await note.getByRole('link', { name: 'Dos' }).click();
  await expect(view.locator('body')).toContainText('Palabras en Dos.md: 1');

  await openPlugins();
  await button('Desactivar Ejemplo').click();
  await page.keyboard.press('Escape');
  await expect(note).not.toContainText('Lectura');
  await expect(row('Uno')).toBeVisible();
});

test('si su código cambia, se para hasta aceptarlo otra vez', async () => {
  await enable('Ejemplo');
  await expect(page.locator('iframe')).toHaveCount(1);
  await writeFile(join(pluginFolder('ejemplo'), 'main.js'), 'grafo.notify("otro")');
  await openPlugins();
  await expect(page.getByRole('listitem', { name: 'Ejemplo' })).toContainText('ha cambiado');
  await expect(page.locator('iframe')).toHaveCount(0);
  await button('Activar Ejemplo').click();
  await expect(page.getByText('Ejemplo: otro')).toBeVisible();
});

test('sin permisos no lee notas, no sale a internet y no llega a la interfaz', async () => {
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await writePlugin(
    'malo',
    `(async () => {
      const found = [];
      const check = async (name, action) => {
        try { if (await action()) found.push(name); } catch {}
      };
      await check('leer', () => grafo.notes.read('Dos.md'));
      await check('listar', () => grafo.notes.list());
      await check('escribir', () => grafo.notes.write('Dos.md', 'x', 'secreto\\n').then(() => true));
      await check('crear', () => grafo.notes.create('Tres.md', 'x').then(() => true));
      await check('invoke', () => window.grafo.invoke ?? parent.grafo ?? top.document);
      await check('disco', () => localStorage || typeof require !== 'undefined');
      await check('fetch', () => fetch('${base}/fetch'));
      await check('script', () => new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '${base}/script';
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      }));
      new Image().src = '${base}/imagen';
      const frame = document.createElement('iframe');
      frame.src = '${base}/marco';
      document.body.append(frame);
      await check('ventana', () => window.open('${base}/ventana'));
      await check('arriba', () => { top.location = '${base}/arriba'; });
      grafo.notify('fin:' + found.join(','));
      setTimeout(() => { location = '${base}/navegar?' + document.cookie; }, 100);
    })();`,
  );
  await enable('malo');
  await expect(page.getByText(/^malo: fin:$/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
  expect(await read('Dos.md')).toBe('secreto\n');
  await expect(row('Tres')).toHaveCount(0);
  await expect(row('Uno')).toBeVisible();
});

test('WebRTC tampoco sale', async () => {
  const base = (server.address() as AddressInfo).port;
  let connections = 0;
  server.on('connection', () => {
    connections++;
  });
  await writePlugin(
    'rtc',
    `(async () => {
      const connection = new RTCPeerConnection({ iceServers: [
        { urls: 'turn:127.0.0.1:${base}?transport=tcp', username: 'a', credential: 'b' },
      ] });
      connection.createDataChannel('x');
      await connection.setLocalDescription(await connection.createOffer());
      setTimeout(() => grafo.notify('hecho'), 1500);
    })();`,
  );
  await enable('rtc');
  await expect(page.getByText('rtc: hecho')).toBeVisible();
  expect(connections).toBe(0);
});

test('con permiso, escribe sin pisar lo que ha cambiado', async () => {
  await writePlugin(
    'editor',
    `grafo.commands.register({ id: 'a', name: 'Probar escritura', async run() {
      const before = await grafo.notes.read('Dos.md');
      await grafo.notes.write('Dos.md', before + 'más', before);
      const late = await grafo.notes.write('Dos.md', 'x', before).catch((e) => e.message);
      const twice = await grafo.notes.create('Uno.md', 'x').catch((e) => e.message);
      await grafo.notes.create('sub/Tres.md', 'nueva');
      grafo.notify(late + ' ' + twice);
    } });`,
    ['notes:read', 'notes:write'],
  );
  await enable('editor');
  await run('Probar escritura');
  await expect(page.getByText('editor: note-changed entry-already-exists')).toBeVisible();
  expect(await read('Dos.md')).toBe('secreto\nmás');
  expect(await read('sub/Tres.md')).toBe('nueva');
  expect(await read('Uno.md')).toContain('# Hola');
});

test('un plugin bloqueado se para y no bloquea la aplicación', async () => {
  await writePlugin(
    'bucle',
    `grafo.commands.register({ id: 'a', name: 'Bloquearse', run() { for (;;); } });`,
  );
  await enable('bucle');
  await run('Bloquearse');
  await row('Uno').click();
  await expect(page.locator('.reading')).toContainText('tres palabras');
  await openPlugins();
  await expect(page.getByText('No respondía y se ha parado.')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('iframe')).toHaveCount(0);
  await button('Reiniciar bucle').click();
  await expect(page.locator('iframe')).toHaveCount(1);
});
