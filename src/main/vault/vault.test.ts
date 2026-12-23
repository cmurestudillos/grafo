import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultFolder } from './createVault';
import { listNotes } from './listNotes';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'grafo-vault-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function addFiles(...paths: string[]): Promise<void> {
  for (const path of paths) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), '');
  }
}

const canRestrictPermissions = process.platform !== 'win32' && process.getuid?.() !== 0;

describe('listNotes', () => {
  it('encuentra las notas de todas las carpetas en orden natural', async () => {
    await addFiles('Nota 10.md', 'Nota 2.md', 'proyectos/web/Idea.MD', 'foto.png', 'md');
    expect((await listNotes(root)).notes).toEqual([
      { path: 'Nota 2.md', name: 'Nota 2', folder: '' },
      { path: 'Nota 10.md', name: 'Nota 10', folder: '' },
      { path: 'proyectos/web/Idea.MD', name: 'Idea', folder: 'proyectos/web' },
    ]);
  });

  it('omite archivos y carpetas ocultos', async () => {
    await addFiles('.grafo/a.md', '.git/b.md', '.oculta.md', 'visible.md');
    expect((await listNotes(root)).notes.map((note) => note.path)).toEqual(['visible.md']);
  });

  it('no trata como nota una carpeta terminada en .md', async () => {
    await addFiles('carpeta.md/dentro.md');
    expect((await listNotes(root)).notes.map((note) => note.path)).toEqual([
      'carpeta.md/dentro.md',
    ]);
  });

  it.skipIf(process.platform === 'win32')('no sigue enlaces simbólicos', async () => {
    await addFiles('a.md');
    await symlink(root, join(root, 'ciclo'));
    expect((await listNotes(root)).notes).toHaveLength(1);
  });

  it.runIf(canRestrictPermissions)('informa de las carpetas que no puede leer', async () => {
    await addFiles('a.md', 'privada/b.md');
    await chmod(join(root, 'privada'), 0o000);
    try {
      const listing = await listNotes(root);
      expect(listing.notes.map((note) => note.path)).toEqual(['a.md']);
      expect(listing.unreadableFolders).toEqual(['privada']);
    } finally {
      await chmod(join(root, 'privada'), 0o700);
    }
  });

  it('falla con un código claro si la bóveda no existe', async () => {
    await expect(listNotes(join(root, 'nada'))).rejects.toMatchObject({ code: 'vault-not-found' });
  });
});

describe('createVaultFolder', () => {
  it('crea la carpeta', async () => {
    await createVaultFolder(join(root, 'nueva'));
    expect((await listNotes(join(root, 'nueva'))).notes).toEqual([]);
  });

  it('no toca lo que ya existe', async () => {
    await writeFile(join(root, 'ocupado'), 'contenido');
    await expect(createVaultFolder(join(root, 'ocupado'))).rejects.toMatchObject({
      code: 'vault-already-exists',
    });
    expect(await readFile(join(root, 'ocupado'), 'utf8')).toBe('contenido');
  });

  it('falla si no existe la carpeta contenedora', async () => {
    await expect(createVaultFolder(join(root, 'x/y'))).rejects.toMatchObject({
      code: 'vault-not-created',
    });
  });
});
