import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PluginStore } from './plugins';

let folder: string;
let root: string;
let store: PluginStore;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-plugins-'));
  root = join(folder, 'boveda');
  await mkdir(root);
  store = new PluginStore(join(folder, 'aceptados'));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function write(id: string, code: string, permissions: string[] = []): Promise<string> {
  const path = join(root, '.grafo', 'plugins', id);
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, 'manifest.json'),
    JSON.stringify({ name: id, version: '1', permissions }),
  );
  await writeFile(join(path, 'main.js'), code);
  return path;
}
const statesOf = async (): Promise<string[]> =>
  (await store.list(root)).map(({ id, state }) => `${id} ${state}`);

it('sin carpeta no hay plugins, y mirar no la crea', async () => {
  expect(await store.list(root)).toEqual([]);
  expect(await store.folder(root)).toBe(join(root, '.grafo', 'plugins'));
});

it('empiezan desactivados y se acepta un código concreto', async () => {
  await write('uno', 'a');
  await write('dos', 'b');
  expect(await statesOf()).toEqual(['dos disabled', 'uno disabled']);
  expect(await store.codeOf(root, 'uno')).toBeNull();

  const hash = (await store.list(root))[1]?.hash ?? '';
  await store.enable(root, 'uno', hash);
  expect(await statesOf()).toEqual(['dos disabled', 'uno enabled']);
  expect((await store.codeOf(root, 'uno'))?.toString()).toBe('a');

  await write('uno', 'otro');
  expect(await statesOf()).toEqual(['dos disabled', 'uno changed']);
  expect(await store.codeOf(root, 'uno')).toBeNull();
  await expect(store.enable(root, 'uno', hash)).rejects.toMatchObject({ code: 'plugin-changed' });

  // Pedir más permisos también cuenta como cambio.
  await write('uno', 'a', ['notes:write']);
  expect(await statesOf()).toEqual(['dos disabled', 'uno changed']);
  await write('uno', 'a');
  await store.disable(root, 'uno');
  expect(await statesOf()).toEqual(['dos disabled', 'uno disabled']);
});

it('muestra los que no se pueden leer', async () => {
  const path = await write('roto', 'a');
  await writeFile(join(path, 'manifest.json'), '{');
  await write('Con Espacios', 'a');
  expect(await statesOf()).toEqual(['Con Espacios invalid', 'roto invalid']);
});

it.skipIf(process.platform === 'win32')('no sigue enlaces simbólicos', async () => {
  const path = await write('uno', 'a');
  await writeFile(join(folder, 'secreto'), 'x');
  await rm(join(path, 'main.js'));
  await symlink(join(folder, 'secreto'), join(path, 'main.js'));
  await symlink(folder, join(root, '.grafo', 'plugins', 'fuera'));
  expect(await statesOf()).toEqual(['uno invalid']);
});
