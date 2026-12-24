import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkMention, linksOf, mentionsOf, planMove, suggestLinks } from '../indexer/linkQueries';
import { VaultIndex } from '../indexer/vaultIndex';
import { EntryMover } from './moveEntry';

let folder: string;
let root: string;
let index: VaultIndex;
let mover: EntryMover;

const read = (path: string): Promise<string> => readFile(join(root, path), 'utf8');
async function write(path: string, text: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
async function brokenLinks(): Promise<number> {
  await index.scan();
  return index.stats().brokenLinks;
}
async function backups(): Promise<string[]> {
  const [vault] = await readdir(join(folder, 'backups')).catch(() => []);
  return vault === undefined ? [] : readdir(join(folder, 'backups', vault));
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-move-'));
  root = join(folder, 'vault');
  await mkdir(root);
  index = new VaultIndex(root, join(folder, 'index.sqlite'));
  mover = new EntryMover(join(folder, 'backups'), async (from, to) => {
    await index.scan();
    return planMove(index.view(), from, to);
  });
});

afterEach(async () => {
  index.close();
  await rm(folder, { recursive: true, force: true });
});

describe('mover', () => {
  it('actualiza los enlaces al renombrar, guarda una copia y lo deshace', async () => {
    const before = '[[Vieja]] ![[vieja#Uno|x]] [t](Vieja.md) `[[Vieja]]`';
    await write('Vieja.md', '# Uno\n[[Vieja#Uno]] [[#Uno]]');
    await write('a/Otra.md', before);
    await write('Ajena.md', '[[Otra]]');

    const { undoId, ...move } = await mover.move(root, 'Vieja.md', 'Nueva.md');
    expect(move).toMatchObject({ path: 'Nueva.md', updated: 2, skipped: [], isIndexed: true });
    expect(await read('a/Otra.md')).toBe('[[Nueva]] ![[Nueva#Uno|x]] [t](../Nueva.md) `[[Vieja]]`');
    expect(await read('Nueva.md')).toBe('# Uno\n[[Nueva#Uno]] [[#Uno]]');
    expect(await brokenLinks()).toBe(0);
    const [backup = ''] = await backups();
    const [vault = ''] = await readdir(join(folder, 'backups'));
    const copy = join(folder, 'backups', vault, backup, 'notes/a/Otra.md');
    expect(await readFile(copy, 'utf8')).toBe(before);

    const undone = await mover.undo(root, undoId ?? '');
    expect(undone).toMatchObject({ from: 'Nueva.md', result: { path: 'Vieja.md', kept: [] } });
    expect(await read('a/Otra.md')).toBe(before);
    expect(await read('Vieja.md')).toBe('# Uno\n[[Vieja#Uno]] [[#Uno]]');
    expect(await brokenLinks()).toBe(0);
    await expect(mover.undo(root, undoId ?? '')).rejects.toMatchObject({
      code: 'undo-unavailable',
    });
  });

  it('al deshacer conserva lo escrito después', async () => {
    await write('Vieja.md', '');
    await write('Uno.md', '[[Vieja]]');
    await write('Dos.md', '[[Vieja]]');
    const { undoId } = await mover.move(root, 'Vieja.md', 'Nueva.md');
    await write('Uno.md', '[[Nueva]] y más');
    const { result } = await mover.undo(root, undoId ?? '');
    expect(result.kept).toEqual(['Uno.md']);
    expect(await read('Uno.md')).toBe('[[Vieja]] y más');
    expect(await read('Dos.md')).toBe('[[Vieja]]');
  });

  it('mueve una carpeta y corrige los enlaces relativos de dentro y de fuera', async () => {
    await write('a/Nota.md', '[o](../Otra.md) [h](Hermana.md) ![f](../foto.png)');
    await write('a/Hermana.md', '');
    await write('Otra.md', '[[a/Nota]] [n](a/Nota.md)');
    await write('foto.png', '');
    await write('b/x.md', '');
    await mover.move(root, 'a', 'b/a');
    expect(await read('b/a/Nota.md')).toBe(
      '[o](../../Otra.md) [h](Hermana.md) ![f](../../foto.png)',
    );
    // El wikilink sigue llevando a la nota por el final de su ruta: no hace falta tocarlo.
    expect(await read('Otra.md')).toBe('[[a/Nota]] [n](b/a/Nota.md)');
    expect(await brokenLinks()).toBe(0);
  });

  it('no deja que un enlace pase a apuntar a otra nota', async () => {
    await write('a/b/Plan.md', 'el bueno');
    await write('Vieja.md', '');
    await write('Origen.md', '[[Plan]] [[Vieja]]');
    // El nombre nuevo choca con uno que ya se enlazaba y que está en más carpetas.
    await mover.move(root, 'Vieja.md', 'Plan.md');
    expect(await read('Origen.md')).toBe('[[a/b/Plan]] [[Plan]]');
  });

  it('no toca los enlaces por alias ni los que ya estaban rotos', async () => {
    await write('Vieja.md', '---\naliases: [Apodo]\n---\n');
    await write('Origen.md', '[[Apodo]] [[Nada]]');
    const move = await mover.move(root, 'Vieja.md', 'Nueva.md');
    expect(move).toMatchObject({ updated: 0, undoId: null });
    expect(await backups()).toEqual([]);
  });

  it('si no se puede mover, no cambia ninguna nota ni deja copia', async () => {
    await write('Vieja.md', 'vieja');
    await write('Ocupada.md', 'ocupada');
    await write('Origen.md', '[[Vieja]]');
    await expect(mover.move(root, 'Vieja.md', 'Ocupada.md')).rejects.toMatchObject({
      code: 'entry-already-exists',
    });
    expect(await read('Origen.md')).toBe('[[Vieja]]');
    expect(await read('Ocupada.md')).toBe('ocupada');
    expect(await backups()).toEqual([]);
  });

  it('conserva solo las últimas copias', async () => {
    await write('N0.md', '');
    await write('Origen.md', '[[N0]]');
    for (let step = 0; step < 12; step++) {
      await mover.move(root, `N${step}.md`, `N${step + 1}.md`);
    }
    expect(await read('Origen.md')).toBe('[[N12]]');
    expect(await backups()).toHaveLength(10);
  });

  it('sin índice mueve la nota y avisa', async () => {
    await write('Vieja.md', '');
    const blind = new EntryMover(join(folder, 'backups'), () => Promise.resolve(null));
    const move = await blind.move(root, 'Vieja.md', 'Nueva.md');
    expect(move).toMatchObject({ path: 'Nueva.md', isIndexed: false, undoId: null });
  });
});

describe('consultas de enlaces', () => {
  it('da los backlinks con contexto y los salientes sin repetir', async () => {
    await write('Nota.md', '[[Otra]] [[otra|x]] [[Nada]] [[#Uno]]');
    await write('Otra.md', 'antes [[Nota]] después\n[[Nota#Uno]]');
    await index.scan();
    const { backlinks, outgoing } = linksOf(index.view(), 'Nota.md');
    expect(backlinks.total).toBe(2);
    expect(backlinks.items[0]).toMatchObject({
      path: 'Otra.md',
      line: 1,
      before: 'antes ',
      match: '[[Nota]]',
      after: ' después',
    });
    expect(outgoing).toEqual([
      { kind: 'wikilink', target: 'Otra', path: 'Otra.md' },
      { kind: 'wikilink', target: 'Nada', path: null },
    ]);
  });

  it('encuentra menciones por nombre y alias, y las enlaza', async () => {
    await write('Plan.md', '---\naliases: [Hoja de ruta]\n---\nPlan');
    await write('Uno.md', 'mi plan y la hoja de ruta');
    await write('Tabla.md', '| a |\n| - |\n| Hoja de Ruta |');
    await index.scan();
    const { items } = await mentionsOf(index.view(), 'Plan.md', () => false);
    expect(items.map(({ path, match }) => [path, match])).toEqual([
      ['Tabla.md', 'Hoja de Ruta'],
      ['Uno.md', 'plan'],
      ['Uno.md', 'hoja de ruta'],
    ]);
    const [, first] = items;
    if (!first) throw new Error('falta la mención');
    expect(linkMention(index.view(), 'Plan.md', first)).toBe('mi [[plan]] y la hoja de ruta');
    expect(linkMention(index.view(), 'Plan.md', { ...first, version: 'otra' })).toBeNull();
    expect(linkMention(index.view(), 'Plan.md', { ...first, start: 0 })).toBeNull();
  });

  it('enlaza con la ruta si el nombre lleva a otra nota, también en tablas', async () => {
    await write('Plan.md', '');
    await write('a/Plan.md', '');
    await write('Tabla.md', '| a |\n| - |\n| plan |');
    await index.scan();
    const { items } = await mentionsOf(index.view(), 'a/Plan.md', () => false);
    const [mention] = items;
    if (!mention) throw new Error('falta la mención');
    expect(linkMention(index.view(), 'a/Plan.md', mention)).toBe(
      '| a |\n| - |\n| [[a/Plan\\|plan]] |',
    );
  });

  it('sugiere el nombre más corto que sirve', async () => {
    await write('Repe.md', '');
    await write('a/Repe.md', '');
    await write('b/Sola.md', '---\naliases: Apodo\n---\n');
    await write('foto.png', '');
    await index.scan();
    const inserts = suggestLinks(index.view(), 'Inicio.md').map(({ insert }) => insert);
    expect(inserts).toEqual(['Repe', 'a/Repe', 'Sola', 'Sola|Apodo', 'foto.png']);
  });

  it('actualiza las tarjetas de los canvas y los enlaces de sus textos, y lo deshace', async () => {
    const canvas = (note: string, link: string): string =>
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'file', file: note, subpath: '#Uno', x: 0, y: 0, width: 1, height: 1 },
          { id: 'b', type: 'text', text: `ver [[${link}|x]] y [[Nada]]`, propio: [1] },
        ],
        extra: true,
      });
    await write('ideas/Vieja.md', '# Uno');
    await write('mapas/Mapa.canvas', canvas('ideas/Vieja.md', 'Vieja'));
    await write('Roto.canvas', '{"nodes": [ideas/Vieja.md');

    const { undoId, ...move } = await mover.move(root, 'ideas/Vieja.md', 'ideas/Nueva.md');
    expect(move).toMatchObject({ updated: 1, skipped: [] });
    expect(await read('mapas/Mapa.canvas')).toBe(canvas('ideas/Nueva.md', 'Nueva'));
    expect(await read('Roto.canvas')).toBe('{"nodes": [ideas/Vieja.md');
    await mover.undo(root, undoId ?? '');
    expect(await read('mapas/Mapa.canvas')).toBe(canvas('ideas/Vieja.md', 'Vieja'));

    await mover.move(root, 'ideas', 'otras');
    expect(await read('mapas/Mapa.canvas')).toBe(canvas('otras/Vieja.md', 'Vieja'));
  });
});
