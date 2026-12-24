/**
 * Mide la aplicación compilada con una bóveda de 10.000 notas: `npm run bench`.
 * Con `GRAFO_APP`, mide ese ejecutable en vez de `out/`. Acaba con error si algo no llega.
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';
import { createVault, folderOf, noteName } from './vault.mjs';

const folder = await mkdtemp(join(tmpdir(), 'grafo-bench-'));
const vault = join(folder, 'Bench');
const userData = join(folder, 'user-data');
const results = [];
const record = (name, value, limit) => {
  results.push({ medida: name, ms: Math.round(value), límite: limit, bien: value <= limit });
};
const timed = async (name, limit, action) => {
  const start = performance.now();
  await action();
  record(name, performance.now() - start, limit);
};

let app;
let page;
async function launch() {
  const executable = process.env.GRAFO_APP;
  app = await electron.launch({
    ...(executable ? { executablePath: executable } : { args: ['.'] }),
    env: { ...process.env, GRAFO_USER_DATA: userData },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(40_000);
  await page.getByRole('button', { name: /^Bench/ }).waitFor();
}
const treeRow = (name) => page.getByRole('treeitem', { name, exact: true });
const openVault = async () => {
  await page.getByRole('button', { name: /^Bench/ }).click();
  // Solo se pintan las filas a la vista, y las carpetas van primero.
  await treeRow(folderOf(0)).waitFor();
};
const indexReady = () => page.locator('.index-status', { hasText: 'enlaces' }).waitFor();

/** Peor hueco entre fotogramas mientras se ejecuta `action`. */
async function worstFrame(action) {
  await page.evaluate(`(() => {
    window.frames_ = { worst: 0, isOn: true };
    let last = performance.now();
    const step = (now) => {
      window.frames_.worst = Math.max(window.frames_.worst, now - last);
      last = now;
      if (window.frames_.isOn) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  })()`);
  await action();
  return page.evaluate(`(window.frames_.isOn = false, window.frames_.worst)`);
}
async function openWithSwitcher(name) {
  await page.keyboard.press('ControlOrMeta+o');
  await page.keyboard.type(name);
  await page.locator('.palette [aria-selected=true]', { hasText: name }).waitFor();
  await page.keyboard.press('Enter');
}

try {
  await createVault(vault);
  await mkdir(userData);
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      language: 'es',
      recentVaults: [{ path: vault, name: 'Bench', lastOpened: 1 }],
    }),
  );
  const size = (await stat(join(vault, 'Enorme.md'))).size;
  console.log(`Nota enorme: ${Math.round(size / 1024)} KB`);

  await launch();
  await timed('abrir la bóveda por primera vez', 1_000, openVault);
  await timed('primer índice', 30_000, indexReady);
  await app.close();

  await launch();
  await timed('reabrir la bóveda', 1_000, openVault);
  await timed('índice al reabrir', 3_000, indexReady);

  await openWithSwitcher(noteName(5));
  await page.locator('.cm-content', { hasText: noteName(5) }).waitFor();
  for (const index of [1_234, 7_777]) {
    await page.keyboard.press('ControlOrMeta+o');
    await page.keyboard.type(noteName(index));
    await page.locator('.palette [aria-selected=true]', { hasText: noteName(index) }).waitFor();
    await timed(`abrir ${folderOf(index)}/${noteName(index)}`, 200, async () => {
      await page.keyboard.press('Enter');
      await page.locator('.cm-content', { hasText: noteName(index) }).waitFor();
    });
  }
  record(
    'peor fotograma al ir a una nota',
    await worstFrame(() => openWithSwitcher(noteName(4_321))),
    50,
  );
  await page.locator('.cm-content', { hasText: noteName(4_321) }).click();
  record(
    'peor fotograma al escribir',
    await worstFrame(() => page.keyboard.type('texto escrito seguido '.repeat(5), { delay: 15 })),
    50,
  );
  for (const query of ['música', '"plan tarea"', 'tag:proyecto casa']) {
    const reply = await page.evaluate(`(async () => {
      const start = performance.now();
      const reply = await window.grafo.invoke('search:notes', ${JSON.stringify(query)});
      return { ok: reply.ok, time: performance.now() - start };
    })()`);
    if (!reply.ok) throw new Error(`Búsqueda fallida: ${query}`);
    record(`buscar ${query}`, reply.time, 100);
  }
  const tree = page.getByRole('tree');
  await tree.hover();
  record(
    'peor fotograma al desplazar el árbol',
    await worstFrame(async () => {
      for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 150);
    }),
    50,
  );

  await openWithSwitcher('Enorme');
  await page.locator('.cm-content', { hasText: 'Nota enorme' }).waitFor();
  const blocked = await worstFrame(() =>
    timed('nota enorme en lectura', 1_000, async () => {
      await page.getByRole('button', { name: 'Lectura', exact: true }).click();
      await page.locator('.reading table').first().waitFor();
    }),
  );
  record('ventana parada al abrirla', blocked, 200);
  await page.locator('.reading').hover();
  record(
    'peor fotograma al desplazarla',
    await worstFrame(async () => {
      for (let i = 0; i < 60; i++) await page.mouse.wheel(0, 400);
    }),
    50,
  );
} finally {
  await app?.close();
  await rm(folder, { recursive: true, force: true });
}

console.table(results);
if (results.some(({ bien }) => !bien)) process.exitCode = 1;
