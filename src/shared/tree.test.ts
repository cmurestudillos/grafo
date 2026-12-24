import { describe, expect, it } from 'vitest';
import { isValidName, noteNameOf, parentOf, relocatePath } from './paths';
import { indexTree, visibleRows } from './tree';

describe('visibleRows', () => {
  const index = indexTree({
    folders: ['a', 'a/b', 'vacía'],
    notes: [
      { path: 'a/b/honda.md', name: 'honda', folder: 'a/b' },
      { path: 'a/nota.md', name: 'nota', folder: 'a' },
      { path: 'raíz.md', name: 'raíz', folder: '' },
    ],
    canvases: [{ path: 'mapa.canvas', name: 'mapa', folder: '' }],
  });
  const paths = (...expanded: string[]) =>
    visibleRows(index, new Set(expanded)).map((row) => `${row.depth}:${row.path}`);

  it('muestra la raíz con las carpetas primero, también las vacías', () => {
    expect(paths()).toEqual(['0:a', '0:vacía', '0:mapa.canvas', '0:raíz.md']);
  });

  it('despliega solo lo que está abierto', () => {
    expect(paths('a')).toEqual([
      '0:a',
      '1:a/b',
      '1:a/nota.md',
      '0:vacía',
      '0:mapa.canvas',
      '0:raíz.md',
    ]);
    expect(paths('a/b')).toEqual(['0:a', '0:vacía', '0:mapa.canvas', '0:raíz.md']);
    expect(paths('a', 'a/b')).toContain('2:a/b/honda.md');
  });
});

describe('rutas', () => {
  it.each(['Nota', 'Año 2026.1', 'ñandú 🐦', 'console'])('acepta el nombre %s', (name) => {
    expect(isValidName(name)).toBe(true);
  });

  it.each([
    '',
    '.oculta',
    '..',
    'a/b',
    'a\\b',
    'a:b',
    'fin.',
    'fin ',
    'CON',
    'nul.txt',
    'a#b',
    'a\n',
  ])('rechaza el nombre %j', (name) => {
    expect(isValidName(name)).toBe(false);
  });

  it('separa carpeta y nombre', () => {
    expect(parentOf('a/b/c.md')).toBe('a/b');
    expect(parentOf('c.md')).toBe('');
    expect(noteNameOf('a/Idea.MD')).toBe('Idea');
  });

  it('reubica lo que cuelga de una carpeta sin confundir prefijos', () => {
    expect(relocatePath('a/b/c.md', 'a', 'z/a')).toBe('z/a/b/c.md');
    expect(relocatePath('ab/c.md', 'a', 'z')).toBe('ab/c.md');
  });
});
