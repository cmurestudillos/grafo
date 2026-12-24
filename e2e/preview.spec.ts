import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let folder: string;
let vault: string;
let app: ElectronApplication;
let page: Page;
let server: Server;
let requests: string[];
let errors: string[];

const sample = (port: number): string => `---
aliases: [muestra]
tags: [prueba]
---
# Nota de muestra

Texto con **negrita**, *cursiva*, ~~tachado~~, \`código\`, #tag/anidado y $e^{i\\pi} = -1$.
Un enlace a [[Otra]], otro a [[Otra#Segunda|la segunda parte]], uno [[roto]] y una [web](https://ejemplo.com).

- [ ] pendiente
- [x] hecha
- normal
  1. dentro

> [!warning]- Título con **negrita**
> Contenido plegado

> [!tip]
> - [ ] tarea en callout

> Una cita

| Izquierda | Derecha |
| :-------- | ------: |
| [[Otra\\|a]] | 2 |

\`\`\`ts
const saludo: string = 'hola';
\`\`\`

\`\`\`mermaid
flowchart LR
  A[Inicio] --> B[Fin]
\`\`\`

$$
\\int_0^1 x^2 \\, dx = \\frac{1}{3}
$$

![[foto.png|120]]

![[Otra#Segunda]]

![remota](http://127.0.0.1:${port}/remota.png)

<details><summary>HTML</summary>Contenido <kbd>Ctrl</kbd></details>

<img src="x" onerror="window.pirata = true"><script>window.pirata = true</script>

---

Con nota al pie[^1].

[^1]: Texto del pie.
`;

const disk = (path: string): Promise<string> => readFile(join(vault, path), 'utf8');
const mode = (name: string): Promise<void> =>
  page.getByRole('button', { name, exact: true }).click();
const reading = (): Locator => page.getByRole('article');
const editor = (): Locator => page.getByRole('textbox', { name: /^Contenido de/ });

async function openNote(name: string): Promise<void> {
  await page.getByRole('treeitem', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 2 }).first()).toBeVisible();
}

/** Lo que tiene que verse igual en lectura y en live preview. */
async function expectRendered(view: Locator): Promise<void> {
  await expect(view.locator('.callout[data-callout="warning"] summary strong')).toHaveText(
    'negrita',
  );
  await expect(view.locator('.table td').first()).toHaveText('a');
  await expect(view.locator('.code-block pre span[style*="color"]').first()).toBeVisible();
  await expect(view.locator('img.diagram')).toBeVisible();
  await expect(view.locator('.math.display .katex')).toBeVisible();
  await expect(view.locator('.math:not(.display) .katex')).toBeVisible();
  await expect(view.locator('.embed')).toContainText('contenido segundo');
  await expect(view.locator('.embed')).not.toContainText('contenido primero');
  await expect(view.locator('kbd')).toHaveText('Ctrl', { useInnerText: false });
  const photo = view.locator('img[src^="grafo-file:"]');
  await expect(photo).toHaveAttribute('width', '120');
  // Como texto: estos tests se compilan sin los tipos del navegador.
  const width = 'document.querySelector(\'img[src^="grafo-file:"]\').naturalWidth';
  await expect.poll(() => page.evaluate(width)).toBeGreaterThan(0);
}

test.beforeEach(async () => {
  requests = [];
  errors = [];
  server = createServer((request, response) => {
    requests.push(request.url ?? '');
    response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  folder = await mkdtemp(join(tmpdir(), 'grafo-e2e-'));
  vault = join(folder, 'Bóveda');
  await mkdir(join(vault, 'medios'), { recursive: true });
  await writeFile(join(vault, 'Muestra.md'), sample((server.address() as AddressInfo).port));
  await writeFile(
    join(vault, 'Otra.md'),
    `# Primera\ncontenido primero\n\n${'relleno\n\n'.repeat(80)}# Segunda\ncontenido segundo\n`,
  );
  await writeFile(join(vault, 'medios/foto.png'), PIXEL);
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
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.getByRole('button', { name: /^Bóveda/ }).click();
});

test.afterEach(async () => {
  await app.close();
  server.close();
  await rm(folder, { recursive: true, force: true });
});

test('la nota de muestra se ve bien en los tres modos', async () => {
  const original = await disk('Muestra.md');
  await openNote('Muestra');
  await expect(editor()).toContainText('Nota de muestra');

  await mode('Lectura');
  await expectRendered(reading());
  await expect(reading().getByRole('heading', { name: 'Nota de muestra' })).toBeVisible();
  await expect(reading().locator('a.broken')).toHaveText('roto');
  await expect(reading().locator('.footnotes')).toContainText('Texto del pie.');
  await expect(reading()).not.toContainText('aliases');

  // El editor solo pinta lo visible: con un zoom pequeño cabe la nota entera.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(0.3);
  });
  await mode('Vista previa en vivo');
  await expectRendered(editor());
  await expect(editor().locator('.live-heading')).toHaveText('Nota de muestra');
  await expect(editor()).not.toContainText('**');

  await mode('Fuente');
  await expect(editor()).toContainText('# Nota de muestra');
  await expect(editor()).toContainText('**negrita**');
  await expect(editor().locator('.markdown')).toHaveCount(0);

  expect(await page.evaluate("'pirata' in window")).toBe(false);
  expect(requests).toEqual([]);
  expect(await disk('Muestra.md')).toBe(original);
  expect(errors).toEqual([]);
});

test('live preview muestra la sintaxis donde está el cursor', async () => {
  await writeFile(join(vault, 'Corta.md'), '# Uno\n\n**a** b\n\n```js\nx\n```\n\nfin');
  await openNote('Corta');
  await expect(editor().locator('.code-block')).toBeVisible();
  await expect(editor()).not.toContainText('# Uno');
  await editor().getByText('Uno').click();
  await expect(editor()).toContainText('# Uno');
  await expect(editor()).not.toContainText('**');
  // Con las flechas se entra en el bloque de código en lugar de saltarlo.
  for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown');
  await expect(editor().locator('.code-block')).toHaveCount(0);
  await expect(editor()).toContainText('```js');
  await page.keyboard.press('End');
  await page.keyboard.type('on');
  await expect.poll(() => disk('Corta.md')).toContain('```json\nx\n```');
});

test('marca tareas en live preview y en lectura', async () => {
  await openNote('Muestra');
  await editor().locator('.live-task').first().click();
  await expect.poll(() => disk('Muestra.md')).toContain('- [x] pendiente');
  await editor().locator('.callout input').click();
  await expect.poll(() => disk('Muestra.md')).toContain('> - [x] tarea en callout');

  await mode('Lectura');
  await reading().getByRole('checkbox').nth(1).click();
  await expect.poll(() => disk('Muestra.md')).toContain('- [ ] hecha');
  await expect(reading().getByRole('checkbox').nth(1)).not.toBeChecked();
});

test('sigue los enlaces, recuerda el modo y va a la parte enlazada', async () => {
  await app.evaluate(({ shell }) => {
    shell.openExternal = (url) => {
      (globalThis as { opened?: string }).opened = url;
      return Promise.resolve();
    };
  });
  await openNote('Muestra');
  await editor().getByText('la segunda parte').click();
  await expect(page.locator('.note > header h2')).toHaveText('Otra');
  await expect(editor().getByText('contenido segundo')).toBeInViewport();

  await mode('Lectura');
  await expect(reading().getByText('contenido segundo')).toBeInViewport();
  await openNote('Muestra');
  await reading().getByRole('link', { name: 'web' }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened))
    .toBe('https://ejemplo.com');
  await reading().getByRole('link', { name: 'roto' }).click();
  await expect(page.locator('.note > header h2')).toHaveText('roto');
  await expect.poll(() => readdir(vault)).toContain('roto.md');
  await openNote('Muestra');
  await reading().getByRole('link', { name: 'la segunda parte' }).click();
  await expect(reading().getByText('contenido segundo')).toBeInViewport();
});

test('una imagen de internet solo se carga al pedirlo', async () => {
  await openNote('Muestra');
  await mode('Lectura');
  const button = reading().getByRole('button', { name: 'Cargar imagen' });
  await button.scrollIntoViewIfNeeded();
  expect(requests).toEqual([]);
  await button.click();
  await expect(reading().locator('img[alt="remota"]')).toBeVisible();
  expect(requests).toEqual(['/remota.png']);
});

test('pega y arrastra imágenes sin sobrescribir', async () => {
  await writeFile(join(vault, 'Vacía.md'), '');
  await openNote('Vacía');
  await editor().click();
  const send = (type: 'paste' | 'drop'): Promise<unknown> =>
    page.evaluate(`{
      const element = document.querySelector('.cm-content');
      const bytes = Uint8Array.from(atob('${PIXEL.toString('base64')}'), (c) => c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], 'gato.png', { type: 'image/png' }));
      const { x, y } = element.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, clientX: x + 30, clientY: y + 20 };
      element.dispatchEvent(
        '${type}' === 'paste'
          ? new ClipboardEvent('paste', { ...init, clipboardData: data })
          : new DragEvent('drop', { ...init, dataTransfer: data }),
      );
    }`);
  await send('paste');
  await expect.poll(() => disk('Vacía.md')).toBe('![[adjuntos/gato.png]]\n');
  await expect(editor().locator('img[src^="grafo-file:"]')).toBeVisible();
  await send('drop');
  await expect.poll(() => disk('Vacía.md')).toContain('![[adjuntos/gato 2.png]]');
  expect(await readFile(join(vault, 'adjuntos/gato 2.png'))).toEqual(PIXEL);

  await page.getByRole('treeitem', { name: 'medios' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Guardar aquí los adjuntos' }).click();
  await expect(page.getByText('se guardarán en «medios»')).toBeVisible();
  await send('paste');
  await expect.poll(() => readdir(join(vault, 'medios'))).toContain('gato.png');
});
