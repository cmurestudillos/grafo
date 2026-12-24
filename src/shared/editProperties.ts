/**
 * Edición de las propiedades de una nota. El YAML no se vuelve a escribir: cada operación devuelve
 * el trozo de texto que cambia, y lo demás conserva sus comentarios, su orden y su formato.
 */
import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  stringify,
  type Pair,
  type Scalar,
  type YAMLSeq,
} from 'yaml';

export const PROPERTY_TYPES = ['text', 'list', 'number', 'checkbox', 'date'] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type PropertyValue = string | string[] | number | boolean | null;

export interface Property {
  key: string;
  /** `complex`: objetos, anclas y textos de varias líneas. Se ven, pero solo se editan en YAML. */
  type: PropertyType | 'complex';
  /** Como está escrito en los números y en los valores complejos, para no cambiarlo al verlo. */
  value: string;
  items: string[];
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

interface Frontmatter {
  /** Posición del YAML. */
  start: number;
  end: number;
  /** Final de la línea que lo cierra. */
  close: number;
}

const FRONTMATTER = /^(\ufeff?---[ \t]*\r?\n)((?:[^\n]*\n)*?)---[ \t]*\r?(?=\n|$)/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NUMBER = /^[-+]?\d+(?:\.\d+)?$/;

export function locateFrontmatter(text: string): Frontmatter | null {
  const match = FRONTMATTER.exec(text);
  if (!match) return null;
  const [whole, open = '', yaml = ''] = match;
  return { start: open.length, end: open.length + yaml.length, close: whole.length };
}

interface Entry {
  property: Property;
  pair: Pair;
  /** Principio de su primera línea y final de la última, dentro del YAML. */
  start: number;
  end: number;
  /** Detrás de los dos puntos. */
  afterColon: number;
}

/** `null` si el YAML no es válido o no es una lista de propiedades. */
function parse(yaml: string): Entry[] | null {
  const document = parseDocument(yaml, { uniqueKeys: false, logLevel: 'silent' });
  const { contents } = document;
  if (document.errors.length > 0) return null;
  if (contents === null || (isScalar(contents) && contents.value === null)) return [];
  if (!isMap(contents) || contents.flow) return null;

  const counts = new Map<string, number>();
  const entries: Entry[] = [];
  for (const pair of contents.items as Pair[]) {
    const { key: name, value } = pair;
    if (!isScalar(name) || !name.range) return null;
    const colon = /^[ \t]*:/.exec(yaml.slice(name.range[1]));
    if (!colon) return null;
    const key = String(name.value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const afterColon = name.range[1] + colon[0].length;
    const last = Math.max(afterColon, endOf(yaml, value));
    entries.push({
      property: propertyOf(key, value, yaml),
      pair,
      start: yaml.lastIndexOf('\n', name.range[0] - 1) + 1,
      end: endOfLine(yaml, last),
      afterColon,
    });
  }
  for (const { property } of entries) {
    // Con el nombre repetido no se sabría cuál de los dos se está editando.
    if ((counts.get(property.key) ?? 0) > 1) property.type = 'complex';
  }
  return entries;
}

function rangeOf(node: unknown): [number, number] | null {
  const range = (node as { range?: [number, number, number] | null } | null)?.range;
  return range ? [range[0], range[1]] : null;
}

/** Final de un valor, sin los saltos de línea que le siguen. 0 si no hay nada escrito. */
function endOf(yaml: string, node: unknown): number {
  const range = rangeOf(node);
  const length = range ? yaml.slice(range[0], range[1]).trimEnd().length : 0;
  return range && length > 0 ? range[0] + length : 0;
}

function endOfLine(yaml: string, position: number): number {
  const end = yaml.indexOf('\n', position);
  return end === -1 ? yaml.length : end;
}

const sourceOf = (yaml: string, node: unknown): string =>
  yaml.slice(rangeOf(node)?.[0] ?? 0, Math.max(rangeOf(node)?.[0] ?? 0, endOf(yaml, node)));

const isPlainNode = (node: unknown): node is Scalar => {
  if (!isScalar(node)) return false;
  return node.anchor === undefined && node.tag === undefined && !isAlias(node);
};

function propertyOf(key: string, node: unknown, yaml: string): Property {
  const source = sourceOf(yaml, node);
  const property = (type: Property['type'], value: string, items: string[] = []): Property => ({
    ...{ key, type, value, items },
  });
  if (key === '<<') return property('complex', source);
  if (isSeq(node)) {
    const { items } = node;
    const isSimple = items.every(
      (item) => isPlainNode(item) && !(typeof item.value === 'string' && item.value.includes('\n')),
    );
    if (!isSimple || node.anchor !== undefined || node.tag !== undefined) {
      return property('complex', source);
    }
    const texts = (items as Scalar[]).map((item) =>
      typeof item.value === 'string' ? item.value : sourceOf(yaml, item),
    );
    return property('list', '', texts);
  }
  if (!isPlainNode(node)) return property('complex', source);
  const { value } = node;
  if (value === null) return property('text', '');
  if (typeof value === 'boolean') return property('checkbox', String(value));
  if (typeof value === 'number')
    return property(NUMBER.test(source) ? 'number' : 'complex', source);
  if (typeof value !== 'string' || value.includes('\n')) return property('complex', source);
  // Entre comillas es un texto, aunque parezca una fecha.
  return property(node.type === 'PLAIN' && isDate(value) ? 'date' : 'text', value);
}

export function isDate(text: string): boolean {
  const match = DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Propiedades de la nota. `null` si el YAML no se puede editar así. Vacío si no tiene. */
export function readProperties(text: string): Property[] | null {
  const place = locateFrontmatter(text);
  if (!place) return [];
  return parse(text.slice(place.start, place.end))?.map(({ property }) => property) ?? null;
}

/** El valor con otro tipo, o `null` si se perdería algo al cambiarlo. */
export function convertProperty(property: Property, type: PropertyType): PropertyValue | undefined {
  const { items } = property;
  if (property.type === 'complex' || (property.type === 'list' && items.length > 1)) {
    return undefined;
  }
  const text = property.type === 'list' ? (items[0] ?? '') : property.value;
  switch (type) {
    case 'text':
      return text;
    case 'list':
      return text === '' ? [] : [text];
    case 'number':
      return text === '' ? 0 : NUMBER.test(text) ? Number(text) : undefined;
    case 'checkbox':
      return text === '' || text === 'false' ? false : text === 'true' ? true : undefined;
    case 'date':
      return isDate(text) ? text : undefined;
  }
}

function write(value: string | number | boolean | null, isDateValue: boolean): string {
  if (value === null) return '';
  // YAML no distingue un texto que parece una fecha de una fecha: las comillas sí.
  if (typeof value === 'string' && !isDateValue && DATE.test(value)) return JSON.stringify(value);
  return stringify({ k: value }, { lineWidth: 0 }).slice(2).trim();
}

function writeKey(key: string): string {
  const written = stringify({ [key]: 1 }, { lineWidth: 0 });
  return written.slice(0, written.lastIndexOf(':'));
}

/** Conserva las comillas que ya tuviera. */
function writeLike(node: unknown, value: string): string {
  if (isScalar(node) && node.type === 'QUOTE_DOUBLE') return JSON.stringify(value);
  if (isScalar(node) && node.type === 'QUOTE_SINGLE') return `'${value.replaceAll("'", "''")}'`;
  return write(value, false);
}

const eolOf = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n');

/**
 * Hace un cambio en el YAML y comprueba que las demás propiedades siguen igual. Ante la duda no
 * cambia nada: `null`.
 */
function edit(
  text: string,
  key: string,
  change: (yaml: string, entry: Entry, eol: string) => TextChange | null,
): TextChange | null {
  const place = locateFrontmatter(text);
  if (!place) return null;
  const yaml = text.slice(place.start, place.end);
  const entries = parse(yaml);
  const entry = entries?.find(({ property }) => property.key === key);
  if (!entries || !entry) return null;
  const result = change(yaml, entry, eolOf(text));
  if (!result || result.from < entry.start || result.to < result.from) return null;
  const position = entries.indexOf(entry);
  const after = parse(yaml.slice(0, result.from) + result.insert + yaml.slice(result.to));
  const others = (list: Entry[], isRemoved: boolean): string =>
    JSON.stringify(
      list.filter((_entry, index) => isRemoved || index !== position).map((item) => item.property),
    );
  if (!after || others(after, after.length < entries.length) !== others(entries, false)) {
    return null;
  }
  return { ...result, from: place.start + result.from, to: place.start + result.to };
}

/** `isDateValue` distingue una fecha de un texto con la misma forma. */
export function setProperty(
  text: string,
  key: string,
  value: PropertyValue,
  isDateValue = false,
): TextChange | null {
  const change = edit(text, key, (yaml, { pair, property, afterColon }, eol) => {
    if (property.type === 'complex') return null;
    const range = rangeOf(pair.value);
    const isInline =
      range !== null &&
      isScalar(pair.value) &&
      endOf(yaml, pair.value) > range[0] &&
      !pair.value.type?.startsWith('BLOCK');
    if (isInline && !Array.isArray(value) && value !== null) {
      const insert =
        typeof value === 'string' && !isDateValue && property.type === 'text'
          ? writeLike(pair.value, value)
          : write(value, isDateValue);
      return { from: range[0], to: endOf(yaml, pair.value), insert };
    }
    const written = !Array.isArray(value)
      ? write(value, isDateValue)
      : value.length === 0
        ? '[]'
        : value.map((item) => `${eol}  - ${write(item, false)}`).join('');
    const isBlock = written === '' || Array.isArray(value) ? written.startsWith(eol) : false;
    const to = Math.max(afterColon, endOf(yaml, pair.value));
    return { from: afterColon, to, insert: isBlock || written === '' ? written : ` ${written}` };
  });
  if (!change) return null;
  const after = text.slice(0, change.from) + change.insert + text.slice(change.to);
  const saved = readProperties(after)?.find((property) => property.key === key);
  const isSaved = Array.isArray(value)
    ? JSON.stringify(saved?.items) === JSON.stringify(value)
    : saved?.value === String(value ?? '');
  return isSaved ? change : null;
}

export function addListItem(text: string, key: string, item: string): TextChange | null {
  const items = readProperties(text)?.find((property) => property.key === key)?.items;
  if (items?.length === 0) return setProperty(text, key, [item]);
  return edit(text, key, (yaml, { pair, property }, eol) => {
    if (property.type !== 'list') return null;
    const { items: nodes, flow } = pair.value as YAMLSeq;
    const last = nodes.at(-1);
    const range = rangeOf(last);
    if (!range) return null;
    const written = write(item, false);
    if (flow) {
      const end = endOf(yaml, last);
      const insert = `, ${/^["']/.test(written) || !/[,[\]{}]/.test(written) ? written : JSON.stringify(item)}`;
      return { from: end, to: end, insert };
    }
    const line = yaml.lastIndexOf('\n', range[0] - 1) + 1;
    const indentation = /^[ \t]*/.exec(yaml.slice(line))?.[0] ?? '';
    const end = endOfLine(yaml, Math.max(range[0], endOf(yaml, last)));
    // El `\r` de una línea de Windows se queda en su sitio.
    const from = yaml[end - 1] === '\r' ? end - 1 : end;
    return { from, to: from, insert: `${eol}${indentation}- ${written}` };
  });
}

export function removeListItem(text: string, key: string, position: number): TextChange | null {
  const items = readProperties(text)?.find((property) => property.key === key)?.items;
  if (items?.length === 1 && position === 0) return setProperty(text, key, []);
  return edit(text, key, (yaml, { pair, property }) => {
    if (property.type !== 'list') return null;
    const { items: nodes, flow } = pair.value as YAMLSeq;
    const range = rangeOf(nodes[position]);
    if (!range) return null;
    const next = rangeOf(nodes[position + 1]);
    if (flow) {
      return next
        ? { from: range[0], to: next[0], insert: '' }
        : { from: endOf(yaml, nodes[position - 1]), to: endOf(yaml, nodes[position]), insert: '' };
    }
    const from = yaml.lastIndexOf('\n', range[0] - 1) + 1;
    const end = endOfLine(yaml, Math.max(range[0], endOf(yaml, nodes[position])));
    return { from, to: Math.min(end + 1, yaml.length), insert: '' };
  });
}

export function renameProperty(text: string, key: string, name: string): TextChange | null {
  const wanted = name.trim();
  const keys = readProperties(text)?.map((property) => property.key);
  if (wanted === '' || /[\r\n]/.test(wanted) || keys?.includes(wanted)) return null;
  return edit(text, key, (yaml, { pair }) => {
    const [from] = rangeOf(pair.key) ?? [0];
    return { from, to: endOf(yaml, pair.key), insert: writeKey(wanted) };
  });
}

/** Sin propiedades ni comentarios, quita también las marcas del frontmatter. */
export function removeProperty(text: string, key: string): TextChange | null {
  const change = edit(text, key, (yaml, { start, end }) => ({
    from: start,
    to: Math.min(end + 1, yaml.length),
    insert: '',
  }));
  const place = locateFrontmatter(text);
  if (!change || !place) return change;
  const rest = text.slice(place.start, change.from) + text.slice(change.to, place.end);
  if (rest.trim() !== '') return change;
  const from = text.startsWith('\ufeff') ? 1 : 0;
  return { from, to: Math.min(endOfLine(text, place.close) + 1, text.length), insert: '' };
}

/** Añade una propiedad de texto vacía al final. Crea el frontmatter si no hay. */
export function addProperty(text: string, base: string): (TextChange & { key: string }) | null {
  const properties = readProperties(text);
  if (!properties) return null;
  const keys = new Set(properties.map((property) => property.key));
  let key = base;
  for (let count = 2; keys.has(key); count++) key = `${base} ${count}`;
  const change = insertLines(text, [`${writeKey(key)}:`]);
  return change && { ...change, key };
}

/** Lleva a la nota las propiedades de una plantilla que todavía no tenga. No toca las que tiene. */
export function mergeProperties(text: string, template: string): TextChange | null {
  const place = locateFrontmatter(template);
  if (!place) return null;
  const yaml = template.slice(place.start, place.end);
  const incoming = parse(yaml);
  const existing = readProperties(text);
  if (!incoming || !existing) return null;
  const keys = new Set(existing.map(({ key }) => key));
  const lines = incoming
    .filter(({ property }) => !keys.has(property.key))
    .map(({ start, end }) => yaml.slice(start, end).trimEnd());
  if (lines.length === 0) return { from: 0, to: 0, insert: '' };
  return insertLines(text, lines);
}

function insertLines(text: string, lines: string[]): TextChange | null {
  const eol = eolOf(text);
  const block = lines
    .flatMap((line) => line.split(/\r?\n/))
    .map((line) => line + eol)
    .join('');
  const place = locateFrontmatter(text);
  if (!place) {
    const from = text.startsWith('\ufeff') ? 1 : 0;
    return { from, to: from, insert: `---${eol}${block}---${eol}` };
  }
  const yaml = text.slice(place.start, place.end);
  const before = parse(yaml);
  const after = parse(yaml + block);
  const kept = JSON.stringify(before?.map(({ property }) => property));
  // Un bloque sin cerrar se tragaría lo añadido.
  if (!before || JSON.stringify(after?.slice(0, before.length).map((e) => e.property)) !== kept) {
    return null;
  }
  return { from: place.end, to: place.end, insert: block };
}
