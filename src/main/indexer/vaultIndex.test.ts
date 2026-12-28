import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { graphOf } from './graphQuery';
import { tagsOf } from './tagQuery';
import { VaultIndex } from './vaultIndex';

let folder: string;
let root: string;
let file: string;
let index: VaultIndex;

const write = (path: string, text: string): Promise<void> => writeFile(join(root, path), text);

/** Consulta con otra conexión, como haría cualquiera que lea el archivo. */
function query(sql: string, target = file): unknown[] {
  const database = new Database(target, { readonly: true });
  try {
    return database.prepare(sql).all();
  } finally {
    database.close();
  }
}

/** Todo el contenido del índice, sin identificadores ni fechas, que dependen del orden. */
function dump(target = file): unknown {
  const from = (table: string, columns: string, key = 'file_id'): unknown[] =>
    query(
      `SELECT files.path AS owner, ${columns} FROM ${table} JOIN files ON files.id = ${key}
       ORDER BY 1, ${columns.replace(/ AS \w+/g, '')}`,
      target,
    );
  return {
    files: query('SELECT path, is_note, hash FROM files ORDER BY path', target),
    links: query(
      `SELECT source.path AS owner, target.path AS destination, links.target, kind, embed, heading,
         block, alias, start, "end", line
       FROM links JOIN files AS source ON source.id = source_id
       LEFT JOIN files AS target ON target.id = target_id ORDER BY 1, start`,
      target,
    ),
    tags: from('tags', 'name, key'),
    aliases: from('aliases', 'name'),
    headings: from('headings', 'level, text, line'),
    blocks: from('blocks', 'name, line'),
    text: from('note_text', 'name, body', 'note_text.rowid'),
  };
}

const destinations = (): unknown[] =>
  query(
    // Por ruta: los identificadores dependen de qué nota se lee antes, y eso cambia con el sistema.
    `SELECT links.target, files.path FROM links JOIN files AS source ON source.id = source_id
     LEFT JOIN files ON files.id = target_id ORDER BY source.path, start`,
  ).map((row) => Object.values(row as Record<string, unknown>));

/** El índice incremental tiene que ser igual a uno creado desde cero. */
async function expectSameAsNew(): Promise<void> {
  const other = join(folder, 'nuevo.sqlite');
  await rm(other, { force: true });
  const fresh = new VaultIndex(root, other);
  await fresh.scan();
  fresh.close();
  expect(dump()).toEqual(dump(other));
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-index-'));
  root = join(folder, 'Bóveda');
  file = join(folder, 'indexes', 'a.sqlite');
  await mkdir(join(root, 'ideas'), { recursive: true });
  await mkdir(join(root, '.oculta'));
  await write('Inicio.md', '---\naliases: [Portada]\n---\n# Hola\n[[Idea]] [[Nada]] #uno ^b1');
  await write('ideas/Idea.md', '[[portada]] ![[foto.png]] #Uno #dos');
  await write('foto.png', '');
  await write('.oculta/x.md', '[[Inicio]]');
  index = new VaultIndex(root, file);
  await index.scan();
});

afterEach(async () => {
  index.close();
  await rm(folder, { recursive: true, force: true });
});

describe('VaultIndex', () => {
  it('indexa enlaces, tags, aliases, encabezados y bloques', () => {
    expect(index.stats()).toEqual({ notes: 2, links: 4, brokenLinks: 1, tags: 2 });
    expect(destinations()).toEqual([
      ['Idea', 'ideas/Idea.md'],
      ['Nada', null],
      ['portada', 'Inicio.md'],
      ['foto.png', 'foto.png'],
    ]);
    expect(dump()).toMatchObject({
      aliases: [{ owner: 'Inicio.md', name: 'Portada' }],
      headings: [{ owner: 'Inicio.md', level: 1, text: 'Hola', line: 4 }],
      blocks: [{ owner: 'Inicio.md', name: 'b1', line: 5 }],
    });
  });

  it('no escribe nada en la bóveda', async () => {
    expect((await readdir(root)).sort()).toEqual(['.oculta', 'Inicio.md', 'foto.png', 'ideas']);
  });

  it('actualiza solo la nota indicada', async () => {
    await write('Inicio.md', '[[Idea|x]] #tres');
    await write('ideas/Idea.md', 'sin indicar');
    await index.update(new Set(['Inicio.md']));
    expect(destinations()).toEqual([
      ['Idea', 'ideas/Idea.md'],
      // El alias ya no existe, aunque la nota que lo usa no se ha vuelto a leer.
      ['portada', null],
      ['foto.png', 'foto.png'],
    ]);
    await index.scan();
    await expectSameAsNew();
  });

  it('arregla y rompe enlaces cuando aparecen y desaparecen archivos', async () => {
    await write('Nada.md', '');
    await index.update(new Set(['Nada.md']));
    expect(index.stats().brokenLinks).toBe(0);
    await expectSameAsNew();

    await rm(join(root, 'ideas'), { recursive: true });
    await rm(join(root, 'foto.png'));
    await index.scan();
    expect(destinations()).toEqual([
      ['Idea', null],
      ['Nada', 'Nada.md'],
    ]);
    await expectSameAsNew();
  });

  it('coincide con uno nuevo tras mover, renombrar y crear homónimas', async () => {
    await rename(join(root, 'ideas'), join(root, 'archivo'));
    await rename(join(root, 'Inicio.md'), join(root, 'archivo', 'inicio.md'));
    await write('Idea.md', '[[inicio]]');
    await index.scan();
    await expectSameAsNew();
    await rename(join(root, 'Idea.md'), join(root, 'idea.md'));
    await index.scan();
    await expectSameAsNew();
  });

  it('detecta al abrir lo que cambió con la aplicación cerrada', async () => {
    index.close();
    const { atime, mtime } = await stat(join(root, 'Inicio.md'));
    const text = await readFile(join(root, 'Inicio.md'), 'utf8');
    // Mismo tamaño y misma fecha de modificación.
    await write('Inicio.md', text.replace('[[Nada]]', '[[Nulo]]'));
    await utimes(join(root, 'Inicio.md'), atime, mtime);
    index = new VaultIndex(root, file);
    await index.scan();
    expect(destinations()).toContainEqual(['Nulo', null]);
    await expectSameAsNew();
  });

  it('no vuelve a leer las notas que siguen igual', async () => {
    let read = 0;
    await index.scan(new Set(), { onProgress: (_done, total) => (read = total) });
    expect(read).toBe(0);
  });

  it('retoma un indexado interrumpido', async () => {
    for (let note = 0; note < 250; note++) await write(`n${note}.md`, `[[n${note + 1}]] #t${note}`);
    let batches = 0;
    await index.scan(new Set(), { isCancelled: () => ++batches > 1 });
    index.close();
    index = new VaultIndex(root, file);
    await index.scan();
    expect(index.stats()).toMatchObject({ notes: 252, tags: 252, brokenLinks: 2 });
    await expectSameAsNew();
    // Escribe 250 notas y las indexa dos veces: en Windows roza el límite normal de 5 s.
  }, 20_000);

  it('regenera el mismo índice', async () => {
    const before = dump();
    await index.rebuild();
    expect(dump()).toEqual(before);
  });

  it.each(['esto no es una base de datos', ''])(
    'se recupera de un archivo dañado',
    async (text) => {
      const before = dump();
      index.close();
      await writeFile(file, text);
      index = new VaultIndex(root, file);
      await index.scan();
      expect(dump()).toEqual(before);
    },
  );

  it('empieza de cero si el esquema es de otra versión', async () => {
    index.close();
    const old = new Database(file);
    old.pragma('user_version = 999');
    old.close();
    index = new VaultIndex(root, file);
    await index.scan();
    await expectSameAsNew();
  });

  it('conserva el índice si la bóveda deja de estar disponible', async () => {
    const before = dump();
    await rename(root, `${root} movida`);
    await expect(index.scan()).rejects.toThrow('ENOENT');
    expect(dump()).toEqual(before);
  });

  it('una nota que no es texto se puede enlazar', async () => {
    await writeFile(join(root, 'Nada.md'), Buffer.from([0xff, 0xfe, 0x00]));
    await index.scan();
    expect(index.stats()).toMatchObject({ notes: 3, brokenLinks: 0 });
  });

  it.skipIf(process.platform === 'win32')('reintenta una nota sin permiso de lectura', async () => {
    await write('Nada.md', '#secreto');
    await chmod(join(root, 'Nada.md'), 0);
    await index.scan();
    expect(index.stats()).toMatchObject({ notes: 3, tags: 2 });
    await chmod(join(root, 'Nada.md'), 0o644);
    await index.scan();
    expect(index.stats()).toMatchObject({ notes: 3, tags: 3 });
  });
});

it('resuelve enlaces con los archivos y aliases del momento', async () => {
  const resolve = (...targets: string[]): (string | null)[] =>
    index.resolve(
      'origen.md',
      targets.map((target) => ({ kind: 'wikilink', target })),
    );
  await write('origen.md', '');
  await index.scan();
  expect(resolve('nueva', 'mote', '')).toEqual([null, null, 'origen.md']);
  await write('nueva.md', '---\naliases: [mote]\n---');
  await index.scan();
  expect(resolve('nueva', 'mote')).toEqual(['nueva.md', 'nueva.md']);
  await write('nueva.md', 'sin alias');
  await index.update(new Set(['nueva.md']));
  expect(resolve('nueva', 'mote')).toEqual(['nueva.md', null]);
});

it('el grafo une cada pareja una vez, sin enlaces rotos ni a uno mismo', async () => {
  await write('a.md', '[[b]] [[b]] [[a]] [[nada]] ![[f.png]] #Uno/Dos');
  await write('b.md', '[[a]]');
  await write('f.png', '');
  await index.scan();
  const { nodes, links } = graphOf(index.view());
  expect(nodes.filter(({ path }) => /^([ab]\.md|f\.png)$/.test(path))).toEqual([
    { path: 'a.md', isNote: true, tags: ['uno/dos'] },
    { path: 'b.md', isNote: true, tags: [] },
    { path: 'f.png', isNote: false, tags: [] },
  ]);
  const pairs = links.map((pair) => pair.map((position) => nodes[position]?.path).sort());
  expect(pairs.filter((pair) => pair.includes('a.md')).sort()).toEqual([
    ['a.md', 'b.md'],
    ['a.md', 'f.png'],
  ]);
});

it('cuenta las notas de cada tag y de los que cuelgan de él', async () => {
  await write('tags1.md', '#Zeta/uno #zeta/dos');
  await write('tags2.md', '#zeta/uno');
  await index.scan();
  expect(tagsOf(index.view()).filter(({ tag }) => /^zeta/i.test(tag))).toEqual([
    { tag: 'zeta', notes: 2 },
    { tag: 'zeta/dos', notes: 1 },
    { tag: 'Zeta/uno', notes: 2 },
  ]);
});
