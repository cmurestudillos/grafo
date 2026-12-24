/**
 * Disposición de la ventana: paneles divididos con pestañas. Todo son funciones puras que
 * devuelven una disposición nueva, o la misma si no hay nada que cambiar.
 */
import { relocatePath } from './paths';
import { EDITOR_MODES, type EditorMode } from './types';

export interface HistoryEntry {
  id: string;
  path: string;
  /** Primera línea visible, desde 1. */
  line: number;
}

export type GraphKind = 'global' | 'local';

export interface Tab {
  id: string;
  /** Si muestra un grafo en vez de notas. */
  graph: GraphKind | null;
  /** Vacío en una pestaña nueva y en un grafo. */
  history: HistoryEntry[];
  /** Entrada del historial que se está viendo. */
  position: number;
  mode: EditorMode;
}

export interface Group {
  type: 'group';
  id: string;
  /** Solo puede estar vacío si es el único panel. */
  tabs: Tab[];
  /** Identificador de la pestaña visible. */
  active: string | null;
}

export interface Split {
  type: 'split';
  id: string;
  direction: 'row' | 'column';
  /** Dos o más. */
  children: LayoutNode[];
  /** Parte que ocupa cada uno. Suman 1. */
  sizes: number[];
}

export type LayoutNode = Group | Split;

export interface Layout {
  root: LayoutNode;
  /** Panel en el que se abren las notas. */
  focused: string;
}

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Divider {
  split: Split;
  /** Separa este hijo del siguiente. */
  index: number;
  rect: Rect;
  /** Espacio que ocupa la división entera. */
  area: Rect;
}

const MAX_HISTORY = 50;
export const MIN_SIZE = 0.1;

const newId = (): string => globalThis.crypto.randomUUID();
const newEntry = (path: string, line = 1): HistoryEntry => ({ id: newId(), path, line });

export function emptyLayout(): Layout {
  const root: Group = { type: 'group', id: newId(), tabs: [], active: null };
  return { root, focused: root.id };
}

export function groupsOf(node: LayoutNode): Group[] {
  return node.type === 'group' ? [node] : node.children.flatMap(groupsOf);
}

export function focusedGroup({ root, focused }: Layout): Group {
  const groups = groupsOf(root);
  const group = groups.find(({ id }) => id === focused) ?? groups[0];
  if (!group) throw new Error('Una disposición tiene siempre algún panel');
  return group;
}

export const activeTabOf = ({ tabs, active }: Group): Tab | null =>
  tabs.find(({ id }) => id === active) ?? null;

export const activeTab = (layout: Layout): Tab | null => activeTabOf(focusedGroup(layout));

export const entryOf = (tab: Tab | null): HistoryEntry | null => tab?.history[tab.position] ?? null;

/** Notas a la vista, una por panel como mucho y sin repetir. */
export function visiblePaths({ root }: Layout): string[] {
  const paths = groupsOf(root).map((group) => entryOf(activeTabOf(group))?.path);
  return [...new Set(paths)].filter((path) => path !== undefined);
}

/** Notas de todas las pestañas, también las que no están a la vista. */
export function openPaths({ root }: Layout): Set<string> {
  const paths = groupsOf(root).flatMap(({ tabs }) => tabs.map((tab) => entryOf(tab)?.path));
  return new Set(paths.filter((path) => path !== undefined));
}

export function tabShowing({ root }: Layout, path: string): Tab | null {
  const tabs = groupsOf(root).flatMap((group) => group.tabs);
  return tabs.find((tab) => entryOf(tab)?.path === path) ?? null;
}

function mapGroups(node: LayoutNode, change: (group: Group) => Group): LayoutNode {
  if (node.type === 'group') return change(node);
  const children = node.children.map((child) => mapGroups(child, change));
  return children.every((child, index) => child === node.children[index])
    ? node
    : { ...node, children };
}

function withGroups(layout: Layout, change: (group: Group) => Group): Layout {
  const root = mapGroups(layout.root, change);
  return root === layout.root ? layout : { ...layout, root };
}

function mapTab(layout: Layout, id: string, change: (tab: Tab) => Tab): Layout {
  return withGroups(layout, (group) => {
    const tabs = group.tabs.map((tab) => (tab.id === id ? change(tab) : tab));
    return tabs.every((tab, index) => tab === group.tabs[index]) ? group : { ...group, tabs };
  });
}

const groupWith = (layout: Layout, tabId: string): Group | null =>
  groupsOf(layout.root).find(({ tabs }) => tabs.some(({ id }) => id === tabId)) ?? null;

export function focusGroup(layout: Layout, id: string): Layout {
  const exists = groupsOf(layout.root).some((group) => group.id === id);
  return exists && layout.focused !== id ? { ...layout, focused: id } : layout;
}

export function addTab(layout: Layout, mode: EditorMode, path?: string): Layout {
  const history = path === undefined ? [] : [newEntry(path)];
  return addToFocused(layout, { id: newId(), graph: null, history, position: 0, mode });
}

/**
 * Lleva a la pestaña de ese grafo. Si no hay ninguna la crea: el global, en el panel activo; el
 * local, en uno nuevo al lado, para verlo junto a la nota.
 */
export function openGraph(layout: Layout, graph: GraphKind, mode: EditorMode): Layout {
  const tabs = groupsOf(layout.root).flatMap((group) => group.tabs);
  const existing = tabs.find((tab) => tab.graph === graph);
  if (existing) return activateTab(layout, existing.id);
  const { id: group, active } = focusedGroup(layout);
  const tab: Tab = { id: newId(), graph, history: [], position: 0, mode };
  const added = addToFocused(layout, tab);
  if (graph === 'global' || active === null) return added;
  // Al sacarla otra vez, el panel debe seguir mostrando la nota que mostraba.
  return splitGroup(activateTab(added, active), group, 'right', tab.id, false);
}

function addToFocused(layout: Layout, tab: Tab): Layout {
  const { id } = focusedGroup(layout);
  return withGroups(layout, (group) => (group.id === id ? insertTab(group, tab) : group));
}

/** La deja visible, detrás de la que se estaba viendo o en `index`. */
function insertTab(group: Group, tab: Tab, index?: number): Group {
  const after = group.tabs.findIndex(({ id }) => id === group.active) + 1;
  const at = index ?? (after === 0 ? group.tabs.length : after);
  return {
    ...group,
    tabs: [...group.tabs.slice(0, at), tab, ...group.tabs.slice(at)],
    active: tab.id,
  };
}

/**
 * Abre la nota en la pestaña visible del panel activo. Si no hay ninguna, la crea. Un grafo no se
 * sustituye: la nota se abre en otro panel que muestre notas o, si no hay, en una pestaña nueva.
 */
export function openPath(layout: Layout, path: string, mode: EditorMode): Layout {
  const tab = activeTab(layout);
  if (tab === null) return addTab(layout, mode, path);
  if (tab.graph !== null) {
    const other = groupsOf(layout.root).find((group) => activeTabOf(group)?.graph === null);
    return other ? openPath(focusGroup(layout, other.id), path, mode) : addTab(layout, mode, path);
  }
  if (entryOf(tab)?.path === path) return layout;
  return mapTab(layout, tab.id, (current) => {
    const history = [...current.history.slice(0, current.position + 1), newEntry(path)].slice(
      -MAX_HISTORY,
    );
    return { ...current, history, position: history.length - 1 };
  });
}

export function canTravel(tab: Tab | null, steps: number): boolean {
  return tab?.history[tab.position + steps] !== undefined;
}

export function travel(layout: Layout, steps: number): Layout {
  const tab = activeTab(layout);
  if (tab === null || !canTravel(tab, steps)) return layout;
  return mapTab(layout, tab.id, (current) => ({ ...current, position: current.position + steps }));
}

export function setMode(layout: Layout, mode: EditorMode): Layout {
  const tab = activeTab(layout);
  if (tab === null || tab.mode === mode) return layout;
  return mapTab(layout, tab.id, (current) => ({ ...current, mode }));
}

export function activateTab(layout: Layout, tabId: string): Layout {
  const target = groupWith(layout, tabId);
  if (!target) return layout;
  const shown = withGroups(layout, (group) =>
    group.id === target.id && group.active !== tabId ? { ...group, active: tabId } : group,
  );
  return focusGroup(shown, target.id);
}

/** Pasa a la pestaña que está `steps` más allá en el panel activo, dando la vuelta. */
export function cycleTab(layout: Layout, steps: number): Layout {
  const { tabs, active } = focusedGroup(layout);
  const index = tabs.findIndex(({ id }) => id === active);
  const next = tabs[(index + steps + tabs.length) % tabs.length];
  return next ? activateTab(layout, next.id) : layout;
}

export function cycleGroup(layout: Layout): Layout {
  const groups = groupsOf(layout.root);
  const index = groups.findIndex(({ id }) => id === layout.focused);
  const next = groups[(index + 1) % groups.length];
  return next ? focusGroup(layout, next.id) : layout;
}

function withoutTab(group: Group, tabId: string): Group {
  const index = group.tabs.findIndex(({ id }) => id === tabId);
  if (index === -1) return group;
  const tabs = group.tabs.filter(({ id }) => id !== tabId);
  if (group.active !== tabId) return { ...group, tabs };
  return { ...group, tabs, active: (tabs[index] ?? tabs.at(-1))?.id ?? null };
}

/** Quita los paneles sin pestañas. Si no queda ninguno, deja uno vacío. */
function tidy(layout: Layout): Layout {
  const clean = (node: LayoutNode): LayoutNode | null => {
    if (node.type === 'group') return node.tabs.length === 0 ? null : node;
    const kept = node.children.flatMap((child, index) => {
      const cleaned = clean(child);
      return cleaned ? [{ child: cleaned, size: node.sizes[index] ?? 0 }] : [];
    });
    const [first] = kept;
    if (!first) return null;
    if (kept.length === 1) return first.child;
    const isSame = kept.length === node.children.length;
    if (isSame && kept.every(({ child }, index) => child === node.children[index])) return node;
    const total = kept.reduce((sum, { size }) => sum + size, 0);
    return {
      ...node,
      children: kept.map(({ child }) => child),
      sizes: kept.map(({ size }) => size / total),
    };
  };
  const previous = focusedGroup(layout);
  const root = clean(layout.root) ?? { ...previous, tabs: [], active: null };
  if (root === layout.root) return layout;
  const groups = groupsOf(root);
  const isFocusedThere = groups.some(({ id }) => id === layout.focused);
  // Si se ha cerrado el panel activo, pasa a serlo el que estaba a su lado.
  const index = groupsOf(layout.root).findIndex(({ id }) => id === layout.focused);
  const next = groups[Math.max(0, Math.min(index, groups.length) - 1)];
  return { root, focused: isFocusedThere ? layout.focused : (next?.id ?? layout.focused) };
}

export function closeTab(layout: Layout, tabId: string): Layout {
  return tidy(withGroups(layout, (group) => withoutTab(group, tabId)));
}

/** Lleva la pestaña a un panel, delante de la que ahora está en `index`. */
export function moveTab(layout: Layout, tabId: string, groupId: string, index?: number): Layout {
  const origin = groupWith(layout, tabId);
  const target = groupsOf(layout.root).find(({ id }) => id === groupId);
  const from = origin?.tabs.findIndex(({ id }) => id === tabId) ?? -1;
  const tab = origin?.tabs[from];
  if (!origin || !target || !tab) return layout;
  let at = index ?? target.tabs.length;
  if (origin === target) {
    if (from < at) at--;
    if (from === at) return activateTab(layout, tabId);
  }
  const moved = withGroups(layout, (group) => {
    const rest = withoutTab(group, tabId);
    return group.id === groupId ? insertTab(rest, tab, at) : rest;
  });
  return tidy(focusGroup(moved, groupId));
}

/**
 * Divide un panel y pone la pestaña en la parte nueva. Con `isCopy`, la original se queda donde
 * está y las dos muestran la misma nota.
 */
export function splitGroup(
  layout: Layout,
  groupId: string,
  side: Side,
  tabId: string,
  isCopy: boolean,
): Layout {
  const origin = groupWith(layout, tabId);
  const tab = origin?.tabs.find(({ id }) => id === tabId);
  if (!origin || !tab || !groupsOf(layout.root).some(({ id }) => id === groupId)) return layout;
  // Separar de un panel su única pestaña lo dejaría igual.
  if (!isCopy && origin.id === groupId && origin.tabs.length === 1) return layout;

  const placed: Tab = isCopy
    ? {
        ...tab,
        id: newId(),
        history: tab.history.map(({ path, line }) => newEntry(path, line)),
      }
    : tab;
  const added: Group = { type: 'group', id: newId(), tabs: [placed], active: placed.id };
  const direction = side === 'left' || side === 'right' ? 'row' : 'column';
  const isBefore = side === 'left' || side === 'top';
  const pair = (node: LayoutNode): LayoutNode[] => (isBefore ? [added, node] : [node, added]);

  const insert = (node: LayoutNode): LayoutNode => {
    if (node.type === 'group') {
      return node.id === groupId
        ? { type: 'split', id: newId(), direction, children: pair(node), sizes: [0.5, 0.5] }
        : node;
    }
    const index = node.children.findIndex(({ id }) => id === groupId);
    if (index === -1 || node.direction !== direction) {
      return { ...node, children: node.children.map(insert) };
    }
    // En la misma dirección no hace falta anidar.
    const half = (node.sizes[index] ?? 0) / 2;
    return {
      ...node,
      children: node.children.flatMap((child, at) => (at === index ? pair(child) : [child])),
      sizes: node.sizes.flatMap((size, at) => (at === index ? [half, half] : [size])),
    };
  };
  const source = isCopy
    ? layout
    : withGroups(layout, (group) => (group.id === origin.id ? withoutTab(group, tabId) : group));
  return tidy({ root: insert(source.root), focused: added.id });
}

/** Mueve el separador que sigue al hijo `index`. `delta` es una parte de la división. */
export function resizeSplit(layout: Layout, splitId: string, index: number, delta: number): Layout {
  const resize = (node: LayoutNode): LayoutNode => {
    if (node.type === 'group') return node;
    if (node.id !== splitId) return { ...node, children: node.children.map(resize) };
    const before = node.sizes[index];
    const after = node.sizes[index + 1];
    if (before === undefined || after === undefined) return node;
    const total = before + after;
    const minimum = Math.min(MIN_SIZE, total / 2);
    const size = Math.max(minimum, Math.min(total - minimum, before + delta));
    const sizes = [...node.sizes];
    sizes[index] = size;
    sizes[index + 1] = total - size;
    return { ...node, sizes };
  };
  return { ...layout, root: resize(layout.root) };
}

export function relocateNotes(layout: Layout, from: string, to: string): Layout {
  return mapEntries(layout, (entry) => {
    const path = relocatePath(entry.path, from, to);
    return path === entry.path ? entry : { ...entry, path };
  });
}

export function mapEntries(layout: Layout, change: (entry: HistoryEntry) => HistoryEntry): Layout {
  return withGroups(layout, (group) => {
    const tabs = group.tabs.map((tab) => {
      const history = tab.history.map(change);
      return history.every((entry, index) => entry === tab.history[index])
        ? tab
        : { ...tab, history };
    });
    return tabs.every((tab, index) => tab === group.tabs[index]) ? group : { ...group, tabs };
  });
}

/** Cierra las pestañas cuya nota ya no existe y la quita del historial de las demás. */
export function pruneNotes(layout: Layout, exists: (path: string) => boolean): Layout {
  let pruned = layout;
  for (const { tabs } of groupsOf(layout.root)) {
    for (const tab of tabs) {
      const current = entryOf(tab);
      if (current !== null && !exists(current.path)) {
        pruned = withGroups(pruned, (group) => withoutTab(group, tab.id));
      } else if (!tab.history.every(({ path }) => exists(path))) {
        const history = tab.history
          .filter(({ path }) => exists(path))
          // Al quitar una, dos iguales pueden quedar seguidas.
          .filter((entry, index, all) => entry === current || all[index + 1]?.path !== entry.path)
          .filter((entry, index, all) => entry === current || all[index - 1]?.path !== entry.path);
        const position = Math.max(
          0,
          history.findIndex((entry) => entry === current),
        );
        pruned = mapTab(pruned, tab.id, (kept) => ({ ...kept, history, position }));
      }
    }
  }
  return pruned === layout ? layout : tidy(pruned);
}

/** Dónde va cada panel y cada separador, en partes de la zona de notas y en orden de lectura. */
export function measure(root: LayoutNode): {
  groups: { group: Group; rect: Rect }[];
  dividers: Divider[];
} {
  const groups: { group: Group; rect: Rect }[] = [];
  const dividers: Divider[] = [];
  const place = (node: LayoutNode, area: Rect): void => {
    if (node.type === 'group') {
      groups.push({ group: node, rect: area });
      return;
    }
    let { left, top } = area;
    node.children.forEach((child, index) => {
      const size = node.sizes[index] ?? 0;
      const isRow = node.direction === 'row';
      const rect = {
        ...{ left, top },
        width: isRow ? area.width * size : area.width,
        height: isRow ? area.height : area.height * size,
      };
      place(child, rect);
      if (isRow) left += rect.width;
      else top += rect.height;
      if (index === node.children.length - 1) return;
      const line = isRow ? { left, top, width: 0, height: area.height } : null;
      dividers.push({
        ...{ split: node, index, area },
        rect: line ?? { left, top, width: area.width, height: 0 },
      });
    });
  };
  place(root, { left: 0, top: 0, width: 1, height: 1 });
  return { groups, dividers };
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

/** Comprueba una disposición guardada. `null` si está dañada. */
export function parseLayout(value: unknown): Layout | null {
  const ids = new Set<string>();
  const readId = (id: unknown): string => {
    if (typeof id !== 'string' || id === '' || ids.has(id)) throw new TypeError('id');
    ids.add(id);
    return id;
  };
  const listOf = <T>(items: unknown, read: (item: unknown) => T): T[] => {
    if (!Array.isArray(items)) throw new TypeError('list');
    return items.map(read);
  };
  const fields = (item: unknown): Fields => {
    if (!isFields(item)) throw new TypeError('object');
    return item;
  };

  const readEntry = (item: unknown): HistoryEntry => {
    const { id, path, line } = fields(item);
    if (typeof path !== 'string' || path === '') throw new TypeError('path');
    if (!Number.isSafeInteger(line) || Number(line) < 1) throw new TypeError('line');
    return { id: readId(id), path, line: Number(line) };
  };
  const readTab = (item: unknown): Tab => {
    const { id, history, position, mode, graph = null } = fields(item);
    const entries = listOf(history, readEntry);
    const known = EDITOR_MODES.find((option) => option === mode);
    const isInside = entries.length === 0 ? position === 0 : entries[Number(position)];
    if (!known || !Number.isSafeInteger(position) || !isInside) throw new TypeError('tab');
    if (graph !== null && graph !== 'global' && graph !== 'local') throw new TypeError('graph');
    if (graph !== null && entries.length > 0) throw new TypeError('graph');
    return { id: readId(id), graph, history: entries, position: Number(position), mode: known };
  };
  const readNode = (item: unknown): LayoutNode => {
    const node = fields(item);
    const id = readId(node['id']);
    if (node['type'] === 'group') {
      const tabs = listOf(node['tabs'], readTab);
      const active = tabs.find((tab) => tab.id === node['active'])?.id ?? tabs[0]?.id ?? null;
      return { type: 'group', id, tabs, active };
    }
    const { direction } = node;
    if (direction !== 'row' && direction !== 'column') throw new TypeError('direction');
    const children = listOf(node['children'], readNode);
    const sizes = listOf(node['sizes'], Number);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    if (
      children.length < 2 ||
      sizes.length !== children.length ||
      !sizes.every((size) => size > 0 && Number.isFinite(size))
    ) {
      throw new TypeError('split');
    }
    return { type: 'split', id, direction, children, sizes: sizes.map((size) => size / total) };
  };

  try {
    const { root, focused } = fields(value);
    const layout = { root: readNode(root), focused: typeof focused === 'string' ? focused : '' };
    return tidy({ ...layout, focused: focusedGroup(layout).id });
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}
