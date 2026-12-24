import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openForReading } from './database';
import { MAX_LINES, MAX_NOTES, searchNotes } from './search';
import { VaultIndex } from './vaultIndex';

let folder: string;
let index: VaultIndex;

async function write(path: string, text: string): Promise<void> {
  const file = join(folder, 'vault', path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}
const search = (text: string) => searchNotes(index.view().database, text);
const paths = (text: string): string[] =>
  search(text)
    .notes.map(({ path }) => path)
    .sort();

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-search-'));
  await write('Plan.md', 'nada\n#obra/casa');
  await write('viajes/Japón.md', 'El café de Tokio\nplanes de viaje #viaje');
  await write('viajes/Roma.md', 'explanada y cafe\nTokio lejos #viaje #obra');
  await write('Código.md', 'usa C++ y e-mail\ncon "comillas" y 100%');
  index = new VaultIndex(join(folder, 'vault'), join(folder, 'index.sqlite'));
  await index.scan();
});

afterEach(async () => {
  index.close();
  await rm(folder, { recursive: true, force: true });
});

describe('searchNotes', () => {
  it.each([
    ['plan', ['Plan.md', 'viajes/Japón.md']],
    ['CAFÉ', ['viajes/Japón.md', 'viajes/Roma.md']],
    ['café tokio', ['viajes/Japón.md', 'viajes/Roma.md']],
    ['line:(café tokio)', ['viajes/Japón.md']],
    ['"de tokio"', ['viajes/Japón.md']],
    ['"cafe tokio"', ['viajes/Roma.md']],
    ['"tokio cafe"', []],
    ['tokio -planes', ['viajes/Roma.md']],
    ['plan OR c++', ['Código.md', 'Plan.md', 'viajes/Japón.md']],
    ['c++', ['Código.md']],
    ['mail', ['Código.md']],
    ['100%', ['Código.md']],
    ['"\\"comillas\\""', ['Código.md']],
    ['/ex\\w+da/', ['viajes/Roma.md']],
    ['/a*/ tag:viaje', ['viajes/Japón.md', 'viajes/Roma.md']],
    ['tag:obra', ['Plan.md', 'viajes/Roma.md']],
    ['tag:#OBRA/casa', ['Plan.md']],
    ['tag:obr', []],
    ['tag:viaje -tag:obra', ['viajes/Japón.md']],
    ['path:VIAJES file:jap', ['viajes/Japón.md']],
    ['path:"viajes/r"', ['viajes/Roma.md']],
    ['-path:viajes', ['Código.md', 'Plan.md']],
    ['file:/^P.*md$/', ['Plan.md']],
    ['japon', ['viajes/Japón.md']],
    ['/(/', []],
    ['   ', []],
  ])('%s', (text, expected) => {
    expect(paths(text)).toEqual(expected);
  });

  it('pone primero las notas con ese nombre y da el contexto', () => {
    const [first, second] = search('plan').notes;
    expect(first).toEqual({ path: 'Plan.md', excerpts: [], hasMore: false });
    expect(second?.excerpts).toEqual([
      { line: 2, before: '', match: 'plan', after: 'es de viaje #viaje' },
    ]);
  });

  it('muestra una coincidencia por línea y avisa si hay más', async () => {
    await write('Larga.md', 'eco eco\n'.repeat(MAX_LINES));
    await write('Más.md', 'eco\n'.repeat(MAX_LINES + 1));
    await index.scan();
    const byPath = new Map(search('eco').notes.map((note) => [note.path, note]));
    expect(byPath.get('Larga.md')).toMatchObject({ hasMore: false });
    expect(byPath.get('Larga.md')?.excerpts.map(({ line }) => line)).toEqual([1, 2, 3, 4, 5]);
    expect(byPath.get('Más.md')).toMatchObject({ hasMore: true });
  });

  it('limita las notas', async () => {
    for (let note = 0; note <= MAX_NOTES; note++) await write(`n/${note}.md`, 'eco');
    await index.scan();
    expect(search('eco')).toMatchObject({ isTruncated: true });
    expect(search('eco').notes).toHaveLength(MAX_NOTES);
  });

  it('sigue los cambios, las notas borradas y las renombradas', async () => {
    await write('Plan.md', 'novedad');
    await rename(join(folder, 'vault/viajes/Roma.md'), join(folder, 'vault/viajes/Milán.md'));
    await rm(join(folder, 'vault/Código.md'));
    await index.scan();
    expect(paths('novedad')).toEqual(['Plan.md']);
    expect(paths('milan')).toEqual(['viajes/Milán.md']);
    expect(paths('roma OR mail')).toEqual([]);
  });
});

it('no abre un índice que falta o es de otra versión', () => {
  const file = join(folder, 'index.sqlite');
  expect(openForReading(join(folder, 'nada.sqlite'))).toBeNull();
  const database = openForReading(file);
  expect(database).not.toBeNull();
  database?.close();
  index.view().database.pragma('user_version = 1');
  expect(openForReading(file)).toBeNull();
});
