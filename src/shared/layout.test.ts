import { describe, expect, it } from 'vitest';
import {
  activateTab,
  activeTab,
  addTab,
  canTravel,
  closeTab,
  cycleGroup,
  cycleTab,
  emptyLayout,
  entryOf,
  focusedGroup,
  focusGroup,
  groupsOf,
  measure,
  MIN_SIZE,
  moveTab,
  openGraph,
  openPath,
  parseLayout,
  pruneNotes,
  relocateNotes,
  resizeSplit,
  setMode,
  splitGroup,
  travel,
  visiblePaths,
  type Layout,
  type LayoutNode,
} from './layout';

const open = (layout: Layout, path: string): Layout => openPath(layout, path, 'live');
const add = (layout: Layout, ...paths: string[]): Layout =>
  paths.reduce((current, path) => addTab(current, 'live', path), layout);
const tabId = (layout: Layout, path: string): string => {
  const tab = groupsOf(layout.root)
    .flatMap(({ tabs }) => tabs)
    .find((candidate) => entryOf(candidate)?.path === path);
  if (!tab) throw new Error(`No hay pestaña de ${path}`);
  return tab.id;
};
const focusedId = (layout: Layout): string => focusedGroup(layout).id;

/** `row(a *b | c)`: el asterisco marca la pestaña visible. */
const draw = (node: LayoutNode): string =>
  node.type === 'group'
    ? node.tabs
        .map((tab) => (tab.id === node.active ? '*' : '') + (entryOf(tab)?.path ?? '?'))
        .join(' ')
    : `${node.direction}(${node.children.map(draw).join(' | ')})`;
const show = (layout: Layout): string => draw(layout.root);

/** Divide el panel activo con una copia de la pestaña visible. */
const split = (layout: Layout, side: 'left' | 'right' | 'top' | 'bottom'): Layout =>
  splitGroup(layout, focusedId(layout), side, activeTab(layout)?.id ?? '', true);

describe('pestañas', () => {
  it('abre en la visible y añade detrás de ella', () => {
    const one = open(emptyLayout(), 'a');
    expect(show(one)).toBe('*a');
    expect(open(one, 'a')).toBe(one);
    expect(show(open(one, 'b'))).toBe('*b');
    const three = add(one, 'b', 'c');
    expect(show(add(activateTab(three, tabId(three, 'a')), 'd'))).toBe('a *d b c');
    expect(show(addTab(one, 'live'))).toBe('a *?');
    expect(show(open(addTab(one, 'live'), 'z'))).toBe('a *z');
  });

  it('al cerrar la visible pasa a la siguiente, y si no, a la anterior', () => {
    const layout = add(emptyLayout(), 'a', 'b', 'c');
    const middle = activateTab(layout, tabId(layout, 'b'));
    expect(show(closeTab(middle, tabId(layout, 'b')))).toBe('a *c');
    expect(show(closeTab(layout, tabId(layout, 'c')))).toBe('a *b');
    expect(show(closeTab(layout, tabId(layout, 'a')))).toBe('b *c');
    expect(show(closeTab(add(emptyLayout(), 'a'), 'no existe'))).toBe('*a');
    const last = add(emptyLayout(), 'a');
    expect(groupsOf(closeTab(last, tabId(last, 'a')).root)).toMatchObject([{ tabs: [] }]);
  });

  it('recorre las pestañas dando la vuelta', () => {
    const layout = add(emptyLayout(), 'a', 'b', 'c');
    expect(show(cycleTab(layout, 1))).toBe('*a b c');
    expect(show(cycleTab(layout, -1))).toBe('a *b c');
    const empty = emptyLayout();
    expect(cycleTab(empty, 1)).toBe(empty);
  });

  it('reordena y mueve entre paneles', () => {
    const layout = add(emptyLayout(), 'a', 'b', 'c');
    const group = focusedId(layout);
    expect(show(moveTab(layout, tabId(layout, 'a'), group, 2))).toBe('b *a c');
    expect(show(moveTab(layout, tabId(layout, 'c'), group, 0))).toBe('*c a b');
    expect(show(moveTab(layout, tabId(layout, 'b'), group, 1))).toBe('a *b c');
    const two = splitGroup(layout, group, 'right', tabId(layout, 'c'), false);
    expect(show(two)).toBe('row(a *b | *c)');
    expect(show(moveTab(two, tabId(two, 'a'), focusedId(two), 0))).toBe('row(*b | *a c)');
    // Al llevarse la última pestaña, el panel desaparece.
    expect(show(moveTab(two, tabId(two, 'c'), group))).toBe('a b *c');
  });
});

describe('historial', () => {
  it('va atrás y adelante, y abrir otra nota descarta lo de delante', () => {
    const layout = open(open(open(emptyLayout(), 'a'), 'b'), 'c');
    const back = travel(layout, -1);
    expect(show(back)).toBe('*b');
    expect(show(travel(back, 1))).toBe('*c');
    expect(canTravel(activeTab(layout), 1)).toBe(false);
    expect(travel(layout, 1)).toBe(layout);
    const other = open(back, 'd');
    expect(activeTab(other)?.history.map(({ path }) => path)).toEqual(['a', 'b', 'd']);
  });

  it('está limitado', () => {
    let layout = emptyLayout();
    for (let note = 0; note < 60; note++) layout = open(layout, String(note));
    expect(activeTab(layout)?.history).toHaveLength(50);
    expect(show(layout)).toBe('*59');
  });

  it('sigue los cambios de ruta y olvida lo borrado', () => {
    const layout = open(open(open(emptyLayout(), 'x/a'), 'b'), 'x/a');
    expect(show(relocateNotes(layout, 'x', 'y'))).toBe('*y/a');
    expect(relocateNotes(layout, 'z', 'y')).toBe(layout);
    const pruned = pruneNotes(layout, (path) => path !== 'b');
    expect(activeTab(pruned)).toMatchObject({ position: 0, history: [{ path: 'x/a' }] });
    expect(pruneNotes(layout, () => true)).toBe(layout);
  });

  it('cierra las pestañas de notas borradas y sus paneles', () => {
    const layout = split(add(emptyLayout(), 'a', 'b'), 'right');
    expect(show(layout)).toBe('row(a *b | *b)');
    expect(show(pruneNotes(layout, (path) => path !== 'b'))).toBe('*a');
    const gone = pruneNotes(layout, () => false);
    expect(show(gone)).toBe('');
    expect(focusedGroup(gone).id).toBe(gone.focused);
  });
});

describe('paneles', () => {
  it('divide en la misma dirección sin anidar y en la otra anidando', () => {
    const one = open(emptyLayout(), 'a');
    const two = open(split(one, 'right'), 'b');
    const three = open(split(two, 'left'), 'c');
    expect(show(three)).toBe('row(*a | *c | *b)');
    expect((three.root as { sizes?: number[] }).sizes).toEqual([0.5, 0.25, 0.25]);
    expect(show(split(three, 'bottom'))).toBe('row(*a | column(*c | *c) | *b)');
    expect(visiblePaths(split(three, 'bottom'))).toEqual(['a', 'c', 'b']);
  });

  it('una copia tiene su propio historial y su propio modo', () => {
    const layout = setMode(split(open(emptyLayout(), 'a'), 'right'), 'reading');
    const modes = groupsOf(layout.root).map((group) => group.tabs[0]?.mode);
    expect(modes).toEqual(['live', 'reading']);
    expect(show(open(layout, 'b'))).toBe('row(*a | *b)');
  });

  it('no separa la única pestaña de su propio panel', () => {
    const layout = open(emptyLayout(), 'a');
    expect(splitGroup(layout, focusedId(layout), 'top', tabId(layout, 'a'), false)).toBe(layout);
  });

  it('al cerrar un panel reparte su espacio y pasa al de al lado', () => {
    const two = open(split(open(emptyLayout(), 'a'), 'right'), 'b');
    const three = open(split(two, 'right'), 'c');
    const closed = closeTab(three, tabId(three, 'c'));
    expect(show(closed)).toBe('row(*a | *b)');
    expect(entryOf(activeTab(closed))?.path).toBe('b');
    const [first = 0, second = 0] = (closed.root as { sizes?: number[] }).sizes ?? [];
    expect(first + second).toBeCloseTo(1);
    expect(show(cycleGroup(closed))).toBe(show(closed));
    expect(entryOf(activeTab(cycleGroup(closed)))?.path).toBe('a');
  });

  it('cambia de tamaño con un mínimo', () => {
    const layout = split(open(emptyLayout(), 'a'), 'right');
    const sizes = (delta: number): number[] | undefined =>
      (resizeSplit(layout, layout.root.id, 0, delta).root as { sizes?: number[] }).sizes;
    expect(sizes(0.2)).toEqual([0.7, 0.30000000000000004]);
    expect(sizes(-5)).toEqual([MIN_SIZE, 1 - MIN_SIZE]);
  });

  it('calcula dónde va cada panel', () => {
    const layout = split(split(open(emptyLayout(), 'a'), 'right'), 'bottom');
    const { groups, dividers } = measure(layout.root);
    const rects = groups.map(({ rect }) => Object.values(rect).join(' '));
    expect(rects).toEqual(['0 0 0.5 1', '0.5 0 0.5 0.5', '0.5 0.5 0.5 0.5']);
    expect(dividers.map(({ rect }) => Object.values<number>({ ...rect }))).toEqual([
      [0.5, 0, 0, 1],
      [0.5, 0.5, 0.5, 0],
    ]);
  });

  it('activar un panel que no existe no cambia nada', () => {
    const layout = emptyLayout();
    expect(focusGroup(layout, 'x')).toBe(layout);
  });
});

describe('grafo', () => {
  const kinds = (layout: Layout): string[] =>
    groupsOf(layout.root).map(({ tabs }) =>
      tabs.map((tab) => tab.graph ?? entryOf(tab)?.path ?? '?').join(' '),
    );

  it('el global va en el panel activo y el local en uno al lado, y no se repiten', () => {
    const note = open(emptyLayout(), 'a');
    const global = openGraph(note, 'global', 'live');
    expect(kinds(global)).toEqual(['a global']);
    const both = openGraph(activateTab(global, tabId(global, 'a')), 'local', 'live');
    expect(kinds(both)).toEqual(['a global', 'local']);
    expect(activeTab(both)?.graph).toBe('local');
    expect(draw(both.root)).toBe('row(*a ? | *?)');
    const again = openGraph(both, 'global', 'live');
    expect(kinds(again)).toEqual(kinds(both));
    expect(activeTab(again)?.graph).toBe('global');
    expect(kinds(openGraph(emptyLayout(), 'local', 'live'))).toEqual(['local']);
  });

  it('una nota nunca sustituye a un grafo', () => {
    const alone = openGraph(emptyLayout(), 'global', 'live');
    expect(kinds(open(alone, 'a'))).toEqual(['global a']);
    const beside = openGraph(open(emptyLayout(), 'a'), 'local', 'live');
    const opened = open(beside, 'b');
    expect(kinds(opened)).toEqual(['b', 'local']);
    expect(entryOf(activeTab(opened))?.path).toBe('b');
  });

  it('se guarda, y lo guardado antes de que hubiera grafos sigue valiendo', () => {
    const layout = openGraph(open(emptyLayout(), 'a'), 'local', 'live');
    expect(parseLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    const old = open(emptyLayout(), 'a');
    const written = JSON.stringify(old).replace('"graph":null,', '');
    expect(written).not.toContain('graph');
    expect(parseLayout(JSON.parse(written))).toEqual(old);
    const odd = JSON.stringify(layout).replace('"local"', '"otro"');
    expect(parseLayout(JSON.parse(odd))).toBeNull();
  });
});

describe('parseLayout', () => {
  const layout = setMode(open(split(add(emptyLayout(), 'a', 'b'), 'bottom'), 'c'), 'source');
  const copy = (): { root: Record<string, unknown> } =>
    JSON.parse(JSON.stringify(layout)) as { root: Record<string, unknown> };

  it('recupera lo guardado', () => {
    expect(parseLayout(copy())).toEqual(layout);
    const empty = emptyLayout();
    expect(parseLayout(JSON.parse(JSON.stringify(empty)))).toEqual(empty);
  });

  it.each([
    ['nada', null],
    ['una lista', []],
    ['sin raíz', { focused: 'x' }],
    ['tamaños de más', { ...copy(), root: { ...copy().root, sizes: [1, 1, 1] } }],
    ['tamaño negativo', { ...copy(), root: { ...copy().root, sizes: [-1, 2] } }],
    ['dirección', { ...copy(), root: { ...copy().root, direction: 'x' } }],
    [
      'ids repetidos',
      { ...copy(), root: { ...copy().root, children: [layout.root, layout.root] } },
    ],
  ])('rechaza %s', (_name, value) => {
    expect(parseLayout(value)).toBeNull();
  });

  it('un panel activo desconocido no impide abrir', () => {
    const parsed = parseLayout({ ...copy(), focused: 'x' });
    expect(parsed && focusedGroup(parsed).id).toBe(parsed?.focused);
  });
});
