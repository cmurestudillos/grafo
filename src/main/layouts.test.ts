import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { emptyLayout, openPath } from '../shared/layout';
import { LayoutStore } from './layouts';

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-layouts-'));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

it('guarda una por bóveda, ignora las dañadas y olvida las antiguas', async () => {
  const store = new LayoutStore(join(folder, 'layouts'));
  const layout = openPath(emptyLayout(), 'a.md', 'live');
  expect(await store.load('/uno')).toBeNull();
  void store.save('/uno', emptyLayout());
  await store.save('/uno', layout);
  await store.save('/dos', emptyLayout());
  expect(await store.load('/uno')).toEqual(layout);
  await store.prune(['/uno']);
  const files = await readdir(join(folder, 'layouts'));
  expect(files).toHaveLength(1);
  expect(await store.load('/dos')).toBeNull();
  await writeFile(join(folder, 'layouts', files[0] ?? ''), '{"root":');
  expect(await store.load('/uno')).toBeNull();
});
