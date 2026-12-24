import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SnapshotStore } from './snapshots';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.UTC(2026, 0, 1);

let folder: string;
let store: SnapshotStore;
const settings = { minutes: 5, days: 30 };
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-snapshots-'));
  store = new SnapshotStore(folder, () => settings);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const keep = (path: string, text: string, at: number, isForced = false): Promise<void> =>
  store.keep('/b', path, text, isForced, at);
const textsOf = async (path: string): Promise<string[]> => {
  const versions = await store.versions('/b', path);
  return Promise.all(versions.map(({ at }) => store.read('/b', path, at)));
};

it('guarda una versión por intervalo y ninguna repetida', async () => {
  await keep('a.md', 'uno ñ', START);
  await keep('a.md', 'dos', START + MINUTE);
  await keep('a.md', 'uno ñ', START + 6 * MINUTE);
  await keep('a.md', 'tres', START + 7 * MINUTE);
  expect(await textsOf('a.md')).toEqual(['tres', 'uno ñ']);
  await keep('a.md', 'cuatro', START + 7 * MINUTE, true);
  expect(await textsOf('a.md')).toEqual(['cuatro', 'tres', 'uno ñ']);
  expect(await store.versions('/otra', 'a.md')).toEqual([]);
});

it('si el reloj se atrasa, sigue guardando', async () => {
  await keep('a.md', 'uno', START);
  await keep('a.md', 'dos', START - DAY);
  expect(await textsOf('a.md')).toEqual(['dos', 'uno']);
});

it('el historial sigue a los archivos que cambian de ruta', async () => {
  await keep('ideas/a.md', 'uno', START);
  await keep('ideas/sub/b.md', 'dos', START);
  await keep('ideas2/c.md', 'tres', START);
  await keep('notas/a.md', 'antes', START - DAY);
  await store.relocate('/b', 'ideas', 'notas');
  expect((await store.files('/b')).map(({ path }) => path).sort()).toEqual([
    ...['ideas2/c.md', 'notas/a.md', 'notas/sub/b.md'],
  ]);
  expect(await textsOf('notas/a.md')).toEqual(['uno', 'antes']);
  await store.relocate('/b', 'notas/a.md', 'b.md');
  expect(await textsOf('b.md')).toEqual(['uno', 'antes']);
  expect(await textsOf('notas/a.md')).toEqual([]);
});

it('borra lo que pasa de los días elegidos', async () => {
  await keep('a.md', 'vieja', START);
  await keep('a.md', 'nueva', START + 20 * DAY);
  await keep('b.md', 'vieja', START);
  await store.pruneAll(START + 31 * DAY);
  expect(await textsOf('a.md')).toEqual(['nueva']);
  expect(await store.files('/b')).toHaveLength(1);
});

it('si ocupa demasiado, borra lo más antiguo', async () => {
  store = new SnapshotStore(folder, () => settings, 1_500);
  const random = (): string => randomBytes(400).toString('hex');
  for (let i = 0; i < 6; i++) await keep(`${i}.md`, random(), START + i * MINUTE);
  const files = await store.files('/b');
  expect(files.length).toBeLessThan(6);
  expect(files[0]?.path).toBe('5.md');
  expect(files.some(({ path }) => path === '0.md')).toBe(false);
});

it('una versión dañada da error y no impide guardar otra', async () => {
  await keep('a.md', 'uno', START);
  const [vault = ''] = await readdir(folder);
  const [file = ''] = await readdir(join(folder, vault));
  await writeFile(join(folder, vault, file, `${START}.gz`), 'roto');
  await expect(store.read('/b', 'a.md', START)).rejects.toMatchObject({
    code: 'version-not-found',
  });
  await keep('a.md', 'dos', START + DAY);
  expect(await store.read('/b', 'a.md', START + DAY)).toBe('dos');
});
