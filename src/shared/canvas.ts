/**
 * Formato JSON Canvas 1.0 (https://jsoncanvas.org/spec/1.0/). Los datos se guardan como se han
 * leído: lo que Grafo no conoce o no entiende no se muestra o se muestra vacío, pero se conserva.
 */

/** Contenido del archivo. No se modifica: cada cambio devuelve uno nuevo. */
export type CanvasData = Readonly<Record<string, unknown>>;

/** Cómo está escrito el JSON, para no reescribir el archivo entero al cambiar una tarjeta. */
export interface CanvasFormat {
  bom: boolean;
  /** `lines`: cada elemento en su línea. Si no, la sangría de `JSON.stringify`. */
  indent: 'lines' | '' | '\t' | '  ' | '    ';
  /** Lo que hay tras el JSON: normalmente nada o un salto de línea. */
  end: string;
}

export interface CanvasDocument {
  data: CanvasData;
  format: CanvasFormat;
}

export const SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type CardSide = (typeof SIDES)[number];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BaseNode extends Box {
  id: string;
  color: string | null;
}

export type CanvasNode = BaseNode &
  (
    | { type: 'text'; text: string }
    | { type: 'file'; file: string; subpath: string }
    | { type: 'link'; url: string }
    | { type: 'group'; label: string }
    /** De un tipo que Grafo no conoce, o al que le falta su contenido. */
    | { type: 'unknown' }
  );

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  /** `null` si el archivo no lo dice: se elige al dibujarla. */
  fromSide: CardSide | null;
  toSide: CardSide | null;
  fromArrow: boolean;
  toArrow: boolean;
  color: string | null;
  label: string;
}

/** Cambio en los campos de un elemento. `undefined` quita el campo. */
export type FieldChange = Readonly<Record<string, unknown>>;

const INDENTS = ['\t', '  ', '    ', ''] as const;
const EMPTY_FORMAT: CanvasFormat = { bom: false, indent: 'lines', end: '' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] | undefined =>
  value === undefined || Array.isArray(value);
const stringOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** `null` si no es un canvas: entonces no se puede editar, para no perder lo que haya. */
export function parseCanvas(source: string): CanvasDocument | null {
  const bom = source.startsWith('\ufeff');
  const text = bom ? source.slice(1) : source;
  // Un archivo vacío es un canvas sin nada.
  if (text.trim() === '') return { data: {}, format: { ...EMPTY_FORMAT, bom } };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || !isList(data['nodes']) || !isList(data['edges'])) return null;
  const body = text.trimEnd();
  const end = text.slice(body.length);
  // Vacío no enseña cómo se escribiría lleno.
  const indent = body === '{}' ? 'lines' : INDENTS.find((option) => write(data, option) === body);
  return { data, format: { bom, indent: indent ?? 'lines', end } };
}

const write = (data: CanvasData, indent: string): string => JSON.stringify(data, null, indent);

export function serializeCanvas({ data, format: { bom, indent, end } }: CanvasDocument): string {
  const body = indent === 'lines' ? writeLines(data) : write(data, indent);
  return `${bom ? '\ufeff' : ''}${body}${end}`;
}

/** Un elemento por línea: los cambios se siguen bien con git y al sincronizar. */
function writeLines(data: CanvasData): string {
  const fields = Object.entries(data).map(([key, value]) => {
    const isLong = Array.isArray(value) && value.length > 0;
    const written = isLong
      ? `[\n${value.map((item) => `\t\t${JSON.stringify(item)}`).join(',\n')}\n\t]`
      : JSON.stringify(value);
    return `\t${JSON.stringify(key)}:${written}`;
  });
  return fields.length === 0 ? '{}' : `{\n${fields.join(',\n')}\n}`;
}

/** Lo ya interpretado: así, lo que no cambia conserva su identidad y no se vuelve a pintar. */
const readNodes = new WeakMap<object, CanvasNode | null>();
const readEdges = new WeakMap<object, CanvasEdge | null>();

function readNode(raw: unknown): CanvasNode | null {
  if (!isRecord(raw)) return null;
  const known = readNodes.get(raw);
  if (known !== undefined) return known;
  const node = toNode(raw);
  readNodes.set(raw, node);
  return node;
}

function toNode(raw: Record<string, unknown>): CanvasNode | null {
  const { id, type, x, y, width, height, color } = raw;
  if (typeof id !== 'string' || ![x, y, width, height].every(Number.isFinite)) return null;
  const base: BaseNode = {
    id,
    ...({ x, y, width, height } as Box),
    color: typeof color === 'string' ? color : null,
  };
  if (type === 'text' && typeof raw['text'] === 'string') {
    return { ...base, type, text: raw['text'] };
  }
  if (type === 'file' && typeof raw['file'] === 'string') {
    return { ...base, type, file: raw['file'], subpath: stringOf(raw['subpath']) };
  }
  if (type === 'link' && typeof raw['url'] === 'string') {
    return { ...base, type, url: raw['url'] };
  }
  if (type === 'group') return { ...base, type, label: stringOf(raw['label']) };
  return { ...base, type: 'unknown' };
}

function readEdge(raw: unknown): CanvasEdge | null {
  if (!isRecord(raw)) return null;
  const known = readEdges.get(raw);
  if (known !== undefined) return known;
  const edge = toEdge(raw);
  readEdges.set(raw, edge);
  return edge;
}

function toEdge(raw: Record<string, unknown>): CanvasEdge | null {
  const { id, fromNode, toNode: to, fromSide, toSide, fromEnd, toEnd, color, label } = raw;
  if (typeof id !== 'string' || typeof fromNode !== 'string' || typeof to !== 'string') return null;
  return {
    id,
    from: fromNode,
    to,
    fromSide: SIDES.find((side) => side === fromSide) ?? null,
    toSide: SIDES.find((side) => side === toSide) ?? null,
    fromArrow: fromEnd === 'arrow',
    toArrow: toEnd !== 'none',
    color: typeof color === 'string' ? color : null,
    label: stringOf(label),
  };
}

const listOf = (data: CanvasData, key: 'nodes' | 'edges'): readonly unknown[] => {
  const list = data[key];
  return Array.isArray(list) ? list : [];
};

/** Con un identificador repetido solo cuenta el primero. */
function uniqueById<T extends { id: string }>(items: readonly (T | null)[]): T[] {
  const seen = new Set<string>();
  return items.filter((item): item is T => {
    if (item === null || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** Tarjetas y grupos que se pueden mostrar, de abajo arriba. */
export const nodesOf = (data: CanvasData): CanvasNode[] =>
  uniqueById(listOf(data, 'nodes').map(readNode));

/** Conexiones entre elementos que existen. */
export function edgesOf(data: CanvasData): CanvasEdge[] {
  const ids = new Set(nodesOf(data).map(({ id }) => id));
  return uniqueById(listOf(data, 'edges').map(readEdge)).filter(
    ({ from, to }) => ids.has(from) && ids.has(to),
  );
}

const isSame = (items: readonly unknown[], others: readonly unknown[]): boolean =>
  items.every((item, index) => item === others[index]);

function changeItems(
  data: CanvasData,
  key: 'nodes' | 'edges',
  changeOf: (id: string) => FieldChange | undefined,
): CanvasData {
  const seen = new Set<string>();
  const current = listOf(data, key);
  const items = current.map((raw) => {
    const id = (key === 'nodes' ? readNode(raw) : readEdge(raw))?.id;
    if (id === undefined || seen.has(id)) return raw;
    seen.add(id);
    const change = changeOf(id);
    const item = raw as Record<string, unknown>;
    if (!change || Object.entries(change).every(([field, value]) => item[field] === value)) {
      return raw;
    }
    const entries = Object.entries({ ...item, ...change });
    return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
  });
  return isSame(items, current) ? data : { ...data, [key]: items };
}

export const changeNodes = (
  data: CanvasData,
  changes: ReadonlyMap<string, FieldChange>,
): CanvasData => changeItems(data, 'nodes', (id) => changes.get(id));

export const changeNode = (data: CanvasData, id: string, change: FieldChange): CanvasData =>
  changeNodes(data, new Map([[id, change]]));

export const changeEdge = (data: CanvasData, id: string, change: FieldChange): CanvasData =>
  changeItems(data, 'edges', (edge) => (edge === id ? change : undefined));

/** Encima de las demás, o debajo de todas, que es el sitio de un grupo. */
export function addNodes(
  data: CanvasData,
  nodes: readonly FieldChange[],
  isBelow = false,
): CanvasData {
  const current = listOf(data, 'nodes');
  return { ...data, nodes: isBelow ? [...nodes, ...current] : [...current, ...nodes] };
}

export const addEdge = (data: CanvasData, edge: FieldChange): CanvasData => ({
  ...data,
  edges: [...listOf(data, 'edges'), edge],
});

/** Quita los elementos y las conexiones que llegaban a ellos. */
export function removeItems(data: CanvasData, ids: ReadonlySet<string>): CanvasData {
  const shown = new Set(nodesOf(data).map(({ id }) => id));
  const edges = listOf(data, 'edges').filter((raw) => {
    const edge = readEdge(raw);
    if (edge === null) return true;
    const losesEnd = [edge.from, edge.to].some((id) => shown.has(id) && ids.has(id));
    return !ids.has(edge.id) && !losesEnd;
  });
  const nodes = listOf(data, 'nodes').filter((raw) => !ids.has(readNode(raw)?.id ?? ''));
  return {
    ...data,
    ...(data['nodes'] !== undefined && { nodes }),
    ...(data['edges'] !== undefined && { edges }),
  };
}

/** Copia unos elementos, desplazados, con las conexiones que haya entre ellos. */
export function duplicateNodes(
  data: CanvasData,
  ids: ReadonlySet<string>,
  offset: number,
): { data: CanvasData; copies: string[] } {
  const names = new Map<string, string>();
  const nodes: FieldChange[] = [];
  for (const raw of listOf(data, 'nodes')) {
    const node = readNode(raw);
    if (node === null || !ids.has(node.id) || names.has(node.id)) continue;
    const id = newId();
    names.set(node.id, id);
    nodes.push({ ...(raw as FieldChange), id, x: node.x + offset, y: node.y + offset });
  }
  const edges = listOf(data, 'edges').flatMap((raw) => {
    const edge = readEdge(raw);
    const fromNode = names.get(edge?.from ?? '');
    const toNode = names.get(edge?.to ?? '');
    if (fromNode === undefined || toNode === undefined) return [];
    return [{ ...(raw as FieldChange), id: newId(), fromNode, toNode }];
  });
  const added = addNodes(data, nodes);
  return {
    data: edges.length === 0 ? added : edges.reduce(addEdge, added),
    copies: [...names.values()],
  };
}

/** Los elementos y, si hay grupos, todo lo que tienen dentro. */
export function withContents(
  nodes: readonly CanvasNode[],
  ids: ReadonlySet<string>,
): ReadonlySet<string> {
  const all = new Set(ids);
  // Un grupo dentro de otro ya queda entero dentro del primero.
  for (const group of nodes) {
    if (group.type !== 'group' || !ids.has(group.id)) continue;
    for (const node of nodes) if (containsBox(group, node)) all.add(node.id);
  }
  return all;
}

const containsBox = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/** Cambia las rutas y los textos del canvas. Devuelve el mismo si no hay nada que cambiar. */
export function rewriteCanvas(
  data: CanvasData,
  rewrite: { path: (path: string) => string; text: (text: string) => string },
): CanvasData {
  const current = listOf(data, 'nodes');
  const nodes = current.map((raw) => {
    if (!isRecord(raw)) return raw;
    const field = { file: 'file', text: 'text', group: 'background' }[stringOf(raw['type'])];
    const value = field === undefined ? undefined : raw[field];
    if (field === undefined || typeof value !== 'string') return raw;
    const next = field === 'text' ? rewrite.text(value) : rewrite.path(value);
    if (next === value) return raw;
    return { ...raw, [field]: next };
  });
  return isSame(nodes, current) ? data : { ...data, nodes };
}

export const newId = (): string => globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 16);
