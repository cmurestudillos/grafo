import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPH_SETTINGS,
  parseGraphSettings,
  selectGraph,
  type GraphData,
  type GraphSettings,
} from './graph';

const note = (path: string, ...tags: string[]) => ({ path, isNote: true, tags });
const data: GraphData = {
  nodes: [
    note('a.md', 'viaje'),
    note('b.md', 'viaje/asia'),
    note('c.md', 'viajero'),
    note('x/d.md'),
    note('sola.md'),
    { path: 'x/foto.png', isNote: false, tags: [] },
    { path: 'suelta.png', isNote: false, tags: [] },
  ],
  links: [
    [0, 1],
    [1, 2],
    [2, 3],
    [0, 5],
  ],
};
const show = (change: Partial<GraphSettings>, center: string | null = null): string => {
  const { nodes, links } = selectGraph(data, { ...DEFAULT_GRAPH_SETTINGS, ...change }, center);
  const pairs = links.map(([a, b]) => `${nodes[a]?.label ?? '?'}-${nodes[b]?.label ?? '?'}`);
  return [...nodes.map(({ label }) => label), '|', ...pairs].join(' ');
};

describe('selectGraph', () => {
  it('muestra las notas y, si se piden, los adjuntos y las huérfanas', () => {
    expect(show({})).toBe('a b c d sola | a-b b-c c-d');
    expect(show({ orphans: false })).toBe('a b c d | a-b b-c c-d');
    expect(show({ attachments: true })).toBe(
      'a b c d sola foto.png suelta.png | a-b b-c c-d a-foto.png',
    );
    expect(show({ attachments: true, orphans: false })).not.toContain('suelta');
  });

  it('filtra por tag, con los anidados, y por carpeta', () => {
    expect(show({ tag: '#Viaje' })).toBe('a b | a-b');
    expect(show({ tag: 'viaje', attachments: true })).toBe('a b foto.png | a-b a-foto.png');
    expect(show({ folder: 'x/' })).toBe('d |');
    expect(show({ folder: 'x', tag: 'viaje' })).toBe('|');
  });

  it('el local llega a los saltos pedidos y conserva la nota central', () => {
    expect(show({ depth: 1 }, 'a.md')).toBe('a b | a-b');
    expect(show({ depth: 3 }, 'a.md')).toBe('a b c d | a-b b-c c-d');
    expect(show({ orphans: false }, 'sola.md')).toBe('sola |');
    expect(show({ tag: 'viajero' }, 'b.md')).toBe('b c | b-c');
    expect(show({}, 'no-existe.md')).toBe('|');
  });

  it('da el color del primer grupo que coincide y cuenta los enlaces a la vista', () => {
    const groups = [
      { kind: 'tag' as const, value: 'viaje/asia', color: '#111111' },
      { kind: 'tag' as const, value: 'viaje', color: '#222222' },
      { kind: 'folder' as const, value: 'x', color: '#333333' },
      { kind: 'folder' as const, value: '', color: '#444444' },
    ];
    const { nodes } = selectGraph(data, { ...DEFAULT_GRAPH_SETTINGS, groups }, null);
    expect(nodes.map(({ color }) => color)).toEqual(['#222222', '#111111', null, '#333333', null]);
    expect(nodes.map(({ degree }) => degree)).toEqual([1, 2, 2, 1, 0]);
  });
});

describe('parseGraphSettings', () => {
  const group = { kind: 'tag', value: 'a', color: '#a1b2c3' };

  it('recupera lo guardado', () => {
    const settings = { ...DEFAULT_GRAPH_SETTINGS, groups: [group], depth: 3 };
    expect(parseGraphSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
  });

  it.each([
    ['nada', null],
    ['profundidad', { depth: 9 }],
    ['color', { groups: [{ ...group, color: 'url(x)' }] }],
    ['fuerza', { forces: { ...DEFAULT_GRAPH_SETTINGS.forces, center: Number.NaN } }],
    ['fuerza que falta', { forces: {} }],
  ])('rechaza %s', (_name, change) => {
    expect(parseGraphSettings(change && { ...DEFAULT_GRAPH_SETTINGS, ...change })).toBeNull();
  });
});
