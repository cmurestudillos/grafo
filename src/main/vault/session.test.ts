import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VaultChange } from '../../shared/types';
import { VaultSession } from './session';
import { watchVault, type VaultChanges } from './watcher';

let root: string;

const fakeIndex = () => ({
  open: vi.fn(() => Promise.resolve()),
  sync: vi.fn(),
  close: vi.fn(() => Promise.resolve()),
});

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'grafo-session-')));
  await writeFile(join(root, 'a.md'), 'uno');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('watchVault', () => {
  it('agrupa los cambios de notas y omite lo oculto y lo que no es una nota', async () => {
    const seen: VaultChanges[] = [];
    const watcher = watchVault(
      root,
      (changes) => seen.push(changes),
      (error) => {
        throw error;
      },
    );
    await watcher.ready;
    try {
      await mkdir(join(root, '.grafo'));
      await writeFile(join(root, '.grafo', 'x.md'), '');
      await writeFile(join(root, 'foto.png'), '');
      await writeFile(join(root, 'a.md'), 'dos');
      await vi.waitFor(() => {
        expect(seen.flatMap((change) => change.changedNotes)).toContain('a.md');
      }, 5_000);
      expect(seen.some((change) => change.structure)).toBe(false);
      expect(seen.some((change) => change.attachments)).toBe(true);

      await mkdir(join(root, 'nueva'));
      await writeFile(join(root, 'nueva', 'b.md'), '');
      await vi.waitFor(() => {
        expect(seen.flatMap((change) => change.changedNotes)).toContain('nueva/b.md');
      }, 5_000);
      expect(seen.some((change) => change.structure)).toBe(true);
      expect(new Set(seen.flatMap((change) => change.changedNotes))).toEqual(
        new Set(['a.md', 'nueva/b.md']),
      );
    } finally {
      await watcher.close();
    }
  });
});

describe('VaultSession', () => {
  it('publica el listado nuevo cuando algo cambia fuera', async () => {
    const changes: VaultChange[] = [];
    const index = fakeIndex();
    const session = new VaultSession(
      {
        onChange: (change) => changes.push(change),
        onWatchError: (error) => {
          throw error;
        },
      },
      index,
    );
    await session.open(root);
    try {
      // El watcher todavía puede estar arrancando: se repite hasta que lo vea.
      let attempt = 0;
      await vi.waitFor(
        async () => {
          await writeFile(join(root, `externa ${attempt++}.md`), '');
          expect(changes.at(-1)?.listing?.notes.length).toBeGreaterThan(1);
          expect(index.sync).toHaveBeenCalledWith(
            expect.arrayContaining([expect.stringMatching(/^externa/)]),
            true,
          );
        },
        { timeout: 5_000, interval: 200 },
      );
      expect(index.open).toHaveBeenCalledWith(root);
    } finally {
      await session.close();
    }
  });

  it('no pierde las notas creadas mientras el watcher arranca', async () => {
    const onChange = vi.fn<(change: VaultChange) => void>();
    const index = fakeIndex();
    index.open.mockImplementation(() => writeFile(join(root, 'temprana.md'), ''));
    const session = new VaultSession({ onChange, onWatchError: vi.fn() }, index);
    const { notes } = await session.open(root);
    expect(notes.map(({ path }) => path)).toEqual(['a.md']);
    try {
      await vi.waitFor(() => {
        const listed = onChange.mock.calls.at(-1)?.[0].listing?.notes.map(({ path }) => path);
        expect(listed).toEqual(['a.md', 'temprana.md']);
      }, 3_000);
      expect(index.sync).toHaveBeenCalledWith([], true);
    } finally {
      await session.close();
    }
  });

  it('ejecuta las operaciones en orden y las rechaza sin bóveda', async () => {
    const session = new VaultSession({ onChange: vi.fn(), onWatchError: vi.fn() }, fakeIndex());
    await expect(session.run(() => Promise.resolve())).rejects.toMatchObject({
      code: 'invalid-request',
    });
    await session.open(root);
    const order: number[] = [];
    await Promise.all([
      session.run(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        order.push(1);
      }),
      session.run(() => Promise.resolve(order.push(2))),
    ]);
    expect(order).toEqual([1, 2]);
    await session.close();
  });
});
