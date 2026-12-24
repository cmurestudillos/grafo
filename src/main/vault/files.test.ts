import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEntry,
  createNoteAt,
  movedPath,
  readAttachment,
  readNote,
  relocateEntry,
  renamedPath,
  resolveEntry,
  saveAttachment,
  saveCopy,
  saveNote,
} from './files';

const renameEntry = async (from: string, path: string, name: string): Promise<string> => {
  const to = await renamedPath(from, path, name);
  await relocateEntry(from, path, to);
  return to;
};
const moveEntry = async (from: string, path: string, folder: string): Promise<string> => {
  const to = await movedPath(from, path, folder);
  await relocateEntry(from, path, to);
  return to;
};

let base: string;
let root: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'grafo-files-'));
  root = join(base, 'vault');
  await mkdir(join(root, 'carpeta'), { recursive: true });
  await writeFile(join(root, 'a.md'), 'uno');
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const disk = (path: string): Promise<string> => readFile(join(root, path), 'utf8');
const isWindows = process.platform === 'win32';
const canRestrictPermissions = !isWindows && process.getuid?.() !== 0;

describe('resolveEntry', () => {
  it.each(['../fuera.md', 'carpeta/../../fuera.md', '/etc/hosts', '.git/config', 'a//b.md', '.'])(
    'rechaza %s',
    async (path) => {
      await expect(resolveEntry(root, path)).rejects.toMatchObject({ code: 'invalid-request' });
    },
  );

  it.skipIf(isWindows)('no sale de la bóveda por un enlace simbólico', async () => {
    await writeFile(join(base, 'secreto.md'), 'x');
    await symlink(base, join(root, 'salida'));
    await symlink(join(base, 'secreto.md'), join(root, 'enlace.md'));
    for (const path of ['salida/secreto.md', 'enlace.md']) {
      await expect(readNote(root, path)).rejects.toMatchObject({ code: 'invalid-request' });
      await expect(saveNote(root, path, 'y', null)).rejects.toMatchObject({
        code: 'invalid-request',
      });
    }
    expect(await readFile(join(base, 'secreto.md'), 'utf8')).toBe('x');
  });
});

describe('leer y guardar', () => {
  it('guarda y encadena versiones sin dejar temporales', async () => {
    const { version } = await readNote(root, 'a.md');
    const first = await saveNote(root, 'a.md', 'dos', version);
    expect(first).toMatchObject({ status: 'saved' });
    if (first.status !== 'saved') return;
    expect((await readNote(root, 'a.md')).version).toBe(first.version);
    expect(await saveNote(root, 'a.md', 'tres', first.version)).toMatchObject({ status: 'saved' });
    expect(await disk('a.md')).toBe('tres');
    expect(await readdir(root)).toEqual(['a.md', 'carpeta']);
  });

  it('no escribe si el archivo ha cambiado fuera', async () => {
    const { version } = await readNote(root, 'a.md');
    await writeFile(join(root, 'a.md'), 'externo');
    expect(await saveNote(root, 'a.md', 'mío', version)).toMatchObject({
      status: 'conflict',
      disk: { text: 'externo' },
    });
    expect(await disk('a.md')).toBe('externo');
  });

  it('no hay conflicto si el cambio externo es idéntico', async () => {
    const { version } = await readNote(root, 'a.md');
    await writeFile(join(root, 'a.md'), 'igual');
    expect(await saveNote(root, 'a.md', 'igual', version)).toMatchObject({ status: 'saved' });
  });

  it('no recrea por su cuenta una nota borrada, pero sí cuando se pide', async () => {
    const { path } = { path: 'carpeta/b.md' };
    await writeFile(join(root, path), 'b');
    const { version } = await readNote(root, path);
    await rm(join(root, 'carpeta'), { recursive: true });
    expect(await saveNote(root, path, 'mío', version)).toEqual({ status: 'conflict', disk: null });
    expect(await saveNote(root, path, 'mío', null)).toMatchObject({ status: 'saved' });
    expect(await disk(path)).toBe('mío');
  });

  it('conserva la marca BOM y los saltos de línea', async () => {
    const original = '\ufeffuno\r\ndos\r\n';
    await writeFile(join(root, 'a.md'), original);
    const { text, version } = await readNote(root, 'a.md');
    expect(text).toBe(original);
    await saveNote(root, 'a.md', `${text}tres`, version);
    expect(await disk('a.md')).toBe(`${original}tres`);
  });

  it('se niega a abrir lo que no es UTF-8', async () => {
    await writeFile(join(root, 'a.md'), Buffer.from([0x61, 0xf1, 0x6f]));
    await expect(readNote(root, 'a.md')).rejects.toMatchObject({ code: 'note-not-text' });
  });

  it('solo lee y escribe notas', async () => {
    await writeFile(join(root, 'foto.png'), 'png');
    await expect(readNote(root, 'foto.png')).rejects.toMatchObject({ code: 'invalid-request' });
  });

  it.runIf(canRestrictPermissions)('respeta los permisos y los archivos protegidos', async () => {
    await chmod(join(root, 'a.md'), 0o640);
    const { version } = await readNote(root, 'a.md');
    const saved = await saveNote(root, 'a.md', 'dos', version);
    expect((await stat(join(root, 'a.md'))).mode & 0o777).toBe(0o640);
    await chmod(join(root, 'a.md'), 0o440);
    await expect(
      saveNote(root, 'a.md', 'tres', saved.status === 'saved' ? saved.version : null),
    ).rejects.toMatchObject({ code: 'entry-not-permitted' });
    expect(await disk('a.md')).toBe('dos');
  });

  it('guarda copias sin pisar las anteriores', async () => {
    expect(await saveCopy(root, 'a.md', 'x', 'copia')).toBe('a (copia).md');
    expect(await saveCopy(root, 'a.md', 'y', 'copia')).toBe('a (copia) 2.md');
    expect(await disk('a (copia).md')).toBe('x');
  });
});

describe('crear, renombrar y mover', () => {
  it('crea con un nombre libre', async () => {
    expect(await createEntry(root, 'note', 'carpeta', 'Nota')).toBe('carpeta/Nota.md');
    expect(await createEntry(root, 'note', 'carpeta', 'Nota')).toBe('carpeta/Nota 2.md');
    expect(await createEntry(root, 'folder', '', 'carpeta')).toBe('carpeta 2');
  });

  it('renombra conservando la extensión y el contenido', async () => {
    await writeFile(join(root, 'B.MD'), 'b');
    expect(await renameEntry(root, 'B.MD', 'v1.2')).toBe('v1.2.MD');
    expect(await disk('v1.2.MD')).toBe('b');
  });

  it('permite cambiar solo las mayúsculas', async () => {
    expect(await renameEntry(root, 'a.md', 'A')).toBe('A.md');
    expect(await readdir(root)).toContain('A.md');
  });

  it('nunca sobrescribe el destino', async () => {
    await writeFile(join(root, 'b.md'), 'dos');
    await writeFile(join(root, 'carpeta', 'a.md'), 'otra');
    await expect(renameEntry(root, 'a.md', 'b')).rejects.toMatchObject({
      code: 'entry-already-exists',
    });
    await expect(moveEntry(root, 'a.md', 'carpeta')).rejects.toMatchObject({
      code: 'entry-already-exists',
    });
    expect([await disk('a.md'), await disk('b.md'), await disk('carpeta/a.md')]).toEqual([
      'uno',
      'dos',
      'otra',
    ]);
  });

  it('mueve notas y carpetas', async () => {
    expect(await moveEntry(root, 'a.md', 'carpeta')).toBe('carpeta/a.md');
    await createEntry(root, 'folder', '', 'otra');
    expect(await moveEntry(root, 'carpeta', 'otra')).toBe('otra/carpeta');
    expect(await disk('otra/carpeta/a.md')).toBe('uno');
  });

  it('no mueve una carpeta dentro de sí misma', async () => {
    await mkdir(join(root, 'carpeta', 'sub'));
    await expect(moveEntry(root, 'carpeta', 'carpeta/sub')).rejects.toMatchObject({
      code: 'move-into-itself',
    });
  });

  it.each(['../b', '.b', 'a/b', ''])('rechaza el nombre %j', async (name) => {
    await expect(renameEntry(root, 'a.md', name)).rejects.toMatchObject({ code: 'invalid-name' });
  });
});

describe('adjuntos', () => {
  const save = (folder: string, content: string): Promise<string> =>
    saveAttachment(root, folder, 'foto', '.png', Buffer.from(content));

  it('crea la carpeta y no sobrescribe', async () => {
    expect(await save('medios/fotos', 'uno')).toBe('medios/fotos/foto.png');
    expect(await save('medios/fotos', 'dos')).toBe('medios/fotos/foto 2.png');
    expect(await disk('medios/fotos/foto.png')).toBe('uno');
    expect((await readAttachment(root, 'medios/fotos/foto 2.png')).toString()).toBe('dos');
    expect(await save('', 'raíz')).toBe('foto.png');
  });

  it('no escribe ni lee fuera de la bóveda', async () => {
    await writeFile(join(base, 'fuera.png'), 'x');
    await expect(save('../otra', 'x')).rejects.toThrow('invalid-request');
    await expect(readAttachment(root, '../fuera.png')).rejects.toThrow('invalid-request');
    await expect(readAttachment(root, 'nada.png')).rejects.toThrow('entry-not-found');
  });

  it.skipIf(isWindows)('no sigue enlaces simbólicos', async () => {
    await writeFile(join(base, 'fuera.png'), 'x');
    await symlink(join(base, 'fuera.png'), join(root, 'enlace.png'));
    await expect(readAttachment(root, 'enlace.png')).rejects.toThrow('invalid-request');
  });
});

describe('createNoteAt', () => {
  it('crea las carpetas que faltan y no sobrescribe', async () => {
    await createNoteAt(root, 'nueva/sub/Idea.md');
    expect(await readFile(join(root, 'nueva/sub/Idea.md'), 'utf8')).toBe('');
    await createNoteAt(root, 'diario/hoy.md', 'año');
    expect(await readFile(join(root, 'diario/hoy.md'), 'utf8')).toBe('año');
    await expect(createNoteAt(root, 'a.md', 'otro')).rejects.toMatchObject({
      code: 'entry-already-exists',
    });
    expect(await readFile(join(root, 'a.md'), 'utf8')).toBe('uno');
    await expect(createNoteAt(root, 'a?.md')).rejects.toMatchObject({ code: 'invalid-name' });
    await expect(createNoteAt(root, '../fuera.md')).rejects.toMatchObject({ code: 'invalid-name' });
  });
});
