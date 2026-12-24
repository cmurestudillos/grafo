/** Qué se ve en el grafo: filtros, vecindad y grupos de color. */
import { isInside, noteNameOf } from './paths';

export interface GraphNode {
  path: string;
  isNote: boolean;
  /** En minúsculas, para comparar. */
  tags: string[];
}

/** Archivos de la bóveda y enlaces entre ellos. Los rotos no llevan a ninguno y no aparecen. */
export interface GraphData {
  nodes: GraphNode[];
  /** Posiciones en `nodes`. Uno por pareja, sin importar el sentido ni cuántas veces se enlazan. */
  links: [number, number][];
}

export const MAX_DEPTH = 5;
const MAX_GROUPS = 50;

/** Límites de cada fuerza, que son los de su control. */
export const FORCE_RANGES = {
  repulsion: { min: 0, max: 300, step: 5 },
  distance: { min: 10, max: 200, step: 5 },
  /** 1 es lo que d3-force calcula para cada enlace. */
  links: { min: 0, max: 2, step: 0.1 },
  center: { min: 0, max: 0.3, step: 0.01 },
} as const;
export type ForceName = keyof typeof FORCE_RANGES;
export type Forces = Record<ForceName, number>;
export const FORCE_NAMES = Object.keys(FORCE_RANGES) as ForceName[];

export interface GraphGroup {
  kind: 'folder' | 'tag';
  value: string;
  /** `#rrggbb`. */
  color: string;
}

export interface GraphSettings {
  /** Sin `#`. Vacío si no se filtra. */
  tag: string;
  folder: string;
  orphans: boolean;
  attachments: boolean;
  /** El primero que coincide da el color. */
  groups: GraphGroup[];
  forces: Forces;
  /** Saltos desde la nota activa en el grafo local. */
  depth: number;
}

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  tag: '',
  folder: '',
  orphans: true,
  attachments: false,
  groups: [],
  forces: { repulsion: 80, distance: 40, links: 1, center: 0.06 },
  depth: 1,
};

export interface ShownNode {
  path: string;
  label: string;
  isNote: boolean;
  /** Enlaces a la vista. */
  degree: number;
  /** `null` si no está en ningún grupo. */
  color: string | null;
}

export interface ShownGraph {
  nodes: ShownNode[];
  /** Posiciones en `nodes`. */
  links: [number, number][];
  /** Nota alrededor de la que se dibuja el grafo local. */
  center: string | null;
}

const tagKey = (tag: string): string => tag.trim().replace(/^#/, '').toLowerCase();
const folderKey = (folder: string): string => folder.trim().replace(/^\/+|\/+$/g, '');

/** También los tags anidados: `a` incluye `a/b`. */
function hasTag({ tags }: GraphNode, key: string): boolean {
  return tags.some((tag) => tag === key || tag.startsWith(`${key}/`));
}

function matches(node: GraphNode, { kind, value }: Omit<GraphGroup, 'color'>): boolean {
  const key = kind === 'tag' ? tagKey(value) : folderKey(value);
  if (key === '') return false;
  return kind === 'tag' ? hasTag(node, key) : node.path !== key && isInside(node.path, key);
}

/** `center` es `null` en el grafo global. En el local, la nota central se ve aunque se filtre. */
export function selectGraph(
  { nodes, links }: GraphData,
  settings: GraphSettings,
  center: string | null,
): ShownGraph {
  const { folder, tag, groups } = settings;
  const isFiltered = folderKey(folder) !== '' || tagKey(tag) !== '';
  const passes = nodes.map(
    (node) =>
      node.path === center ||
      (node.isNote &&
        (folderKey(folder) === '' || matches(node, { kind: 'folder', value: folder })) &&
        (tagKey(tag) === '' || matches(node, { kind: 'tag', value: tag }))),
  );
  const kept = new Set<number>();
  nodes.forEach((node, index) => {
    if (passes[index] || (!node.isNote && settings.attachments && !isFiltered)) kept.add(index);
  });
  if (settings.attachments && isFiltered) {
    // Un adjunto no tiene tags: se ve si lo enlaza una nota que se ve.
    for (const [a, b] of links) {
      if (passes[a] && !nodes[b]?.isNote) kept.add(b);
      if (passes[b] && !nodes[a]?.isNote) kept.add(a);
    }
  }

  let shownLinks = links.filter(([a, b]) => kept.has(a) && kept.has(b));
  let shown = kept;
  if (center !== null) {
    shown = neighbourhood(
      nodes.findIndex(({ path }) => path === center),
      shownLinks,
      settings.depth,
    );
    shownLinks = shownLinks.filter(([a, b]) => shown.has(a) && shown.has(b));
  }
  const degrees = new Map<number, number>();
  for (const index of shownLinks.flat()) degrees.set(index, (degrees.get(index) ?? 0) + 1);

  const positions = new Map<number, number>();
  const result: ShownNode[] = [];
  nodes.forEach((node, index) => {
    const degree = degrees.get(index) ?? 0;
    if (!shown.has(index)) return;
    if (center === null && !settings.orphans && degree === 0) return;
    positions.set(index, result.length);
    result.push({
      path: node.path,
      label: node.isNote ? noteNameOf(node.path) : node.path.slice(node.path.lastIndexOf('/') + 1),
      isNote: node.isNote,
      degree,
      color: groups.find((group) => matches(node, group))?.color ?? null,
    });
  });
  return {
    nodes: result,
    links: shownLinks.map(([a, b]) => [positions.get(a) ?? 0, positions.get(b) ?? 0]),
    center,
  };
}

/** Lo que está a `depth` saltos o menos. Vacío si `start` es -1. */
function neighbourhood(start: number, links: [number, number][], depth: number): Set<number> {
  if (start === -1) return new Set();
  const neighbours = new Map<number, number[]>();
  const connect = (from: number, to: number): void => {
    const list = neighbours.get(from);
    if (list) list.push(to);
    else neighbours.set(from, [to]);
  };
  for (const [a, b] of links) {
    connect(a, b);
    connect(b, a);
  }
  const found = new Set([start]);
  let edge = [start];
  for (let step = 0; step < depth && edge.length > 0; step++) {
    edge = edge
      .flatMap((index) => neighbours.get(index) ?? [])
      .filter((index) => !found.has(index));
    for (const index of edge) found.add(index);
  }
  return found;
}

/** Comprueba unas preferencias guardadas. `null` si están dañadas. */
export function parseGraphSettings(value: unknown): GraphSettings | null {
  const isFields = (item: unknown): item is Record<string, unknown> =>
    typeof item === 'object' && item !== null;
  const isBetween = (item: unknown, min: number, max: number): item is number =>
    typeof item === 'number' && item >= min && item <= max;

  if (!isFields(value)) return null;
  const { tag, folder, orphans, attachments, groups, forces, depth } = value;
  if (typeof tag !== 'string' || typeof folder !== 'string') return null;
  if (typeof orphans !== 'boolean' || typeof attachments !== 'boolean') return null;
  if (!isBetween(depth, 1, MAX_DEPTH) || !Number.isInteger(depth)) return null;
  if (!Array.isArray(groups) || groups.length > MAX_GROUPS || !isFields(forces)) return null;

  const parsedGroups: GraphGroup[] = [];
  for (const group of groups as unknown[]) {
    if (!isFields(group)) return null;
    const { kind, value: matched, color } = group;
    if ((kind !== 'folder' && kind !== 'tag') || typeof matched !== 'string') return null;
    if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return null;
    parsedGroups.push({ kind, value: matched, color });
  }
  const parsedForces = { ...DEFAULT_GRAPH_SETTINGS.forces };
  for (const name of FORCE_NAMES) {
    const force = forces[name];
    if (!isBetween(force, FORCE_RANGES[name].min, FORCE_RANGES[name].max)) return null;
    parsedForces[name] = force;
  }
  return { tag, folder, orphans, attachments, groups: parsedGroups, forces: parsedForces, depth };
}
