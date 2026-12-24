/** De Markdown a un árbol HTML saneado, listo para que React lo pinte. */
import type { Blockquote, Code, InlineCode, Nodes, Paragraph, PhrasingContent, Root } from 'mdast';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema, type Options as Schema } from 'rehype-sanitize';
import remarkRehype, { defaultHandlers, type Options } from 'remark-rehype';
import { unified } from 'unified';
import { BLOCK_ID, CALLOUT, calloutOf, parseMarkdown, type Callout } from '../../../shared/parser';
import type { Tag, Wikilink } from '../../../shared/parser/syntax';

type Handlers = NonNullable<Options['handlers']>;
type Handler = NonNullable<Handlers['blockquote']>;
type HandlerResult = ReturnType<Handler>;
type State = Parameters<Handler>[0];
type HastElement = Extract<HandlerResult, { type: 'element' }>;
type HastContent = HastElement['children'][number];

export interface RenderLabels {
  footnotes: string;
  footnoteBack: string;
}

/** Un callout ya separado en título y contenido. */
interface CalloutData {
  callout: Callout;
  title: PhrasingContent[];
}

const ID_PREFIX = /^user-content-/;

const callouts = new WeakMap<Blockquote, CalloutData>();

/**
 * Lista blanca de HTML. Los elementos `grafo-*` son los propios, que pinta React. Una nota podría
 * escribirlos a mano: por eso sus componentes tratan los atributos como texto cualquiera.
 */
const schema: Schema = {
  ...defaultSchema,
  // `source` y `picture` podrían pedir imágenes de internet sin pasar por el aviso.
  tagNames: [
    ...(defaultSchema.tagNames ?? []).filter((name) => name !== 'source' && name !== 'picture'),
    ...['mark', 'u', 'small', 'figure', 'figcaption', 'abbr'],
    ...['grafo-paragraph', 'grafo-link', 'grafo-embed', 'grafo-tag', 'grafo-code', 'grafo-math'],
    ...['grafo-callout', 'grafo-callout-title', 'grafo-callout-body'],
  ],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'dataLine'],
    'grafo-link': ['dataTarget', 'dataHeading', 'dataBlock'],
    'grafo-embed': ['dataTarget', 'dataHeading', 'dataBlock', 'dataAlias'],
    'grafo-code': ['dataLang'],
    'grafo-math': ['dataDisplay'],
    'grafo-callout': ['dataType', 'dataFold'],
    'grafo-callout-title': ['dataFold'],
  },
};

const element = (
  tagName: string,
  properties: HastElement['properties'],
  children: HastContent[],
): HastElement => ({ type: 'element', tagName, properties, children });

const textOf = (value: string): HastContent => ({ type: 'text', value });

const handlers: Handlers = {
  // Un salto de línea en la nota es un salto en pantalla, como en el editor.
  text(_state, node: { value: string }): HastContent[] {
    return node.value
      .split(/[ \t]*(?:\r\n|\r|\n)[ \t]*/)
      .flatMap((line, index) =>
        index === 0 ? [textOf(line)] : [element('br', {}, []), textOf(line)],
      );
  },
  break: () => element('br', {}, []),
  paragraph(state, node: Paragraph) {
    const paragraph = defaultHandlers.paragraph(state, node);
    // Una nota incrustada tiene bloques, y un `<p>` no puede contenerlos.
    const hasEmbed = node.children.some((child) => child.type === 'wikilink' && child.embed);
    if (hasEmbed) paragraph.tagName = 'grafo-paragraph';
    return paragraph;
  },
  wikilink(_state, node: Wikilink): HastElement | HastContent {
    const { target, heading, block, alias, embed, value } = node;
    if (target === '' && heading === null && block === null) return textOf(value);
    const properties = {
      dataTarget: target,
      ...(heading !== null && { dataHeading: heading }),
      ...(block !== null && { dataBlock: block }),
    };
    if (embed) {
      return element(
        'grafo-embed',
        { ...properties, ...(alias !== null && { dataAlias: alias }) },
        [],
      );
    }
    const label =
      alias ??
      [target, ...(heading?.split('#') ?? []), block === null ? '' : `^${block}`]
        .filter(Boolean)
        .join(' › ');
    return element('grafo-link', properties, [textOf(label)]);
  },
  tag: (_state, node: Tag) => element('grafo-tag', {}, [textOf(`#${node.value}`)]),
  inlineMath(_state, node: Nodes & { value: string }) {
    // `$$x$$` en medio de un párrafo también es una fórmula centrada.
    const { start, end } = node.position ?? {};
    const length = (end?.offset ?? 0) - (start?.offset ?? 0);
    const isDisplay = length - node.value.length >= 4;
    return element('grafo-math', isDisplay ? { dataDisplay: 'true' } : {}, [textOf(node.value)]);
  },
  math: (_state, node: { value: string }) =>
    element('grafo-math', { dataDisplay: 'true' }, [textOf(node.value)]),
  code(state, node: Code) {
    const code = element('grafo-code', node.lang ? { dataLang: node.lang } : {}, [
      textOf(node.value),
    ]);
    state.patch(node, code);
    return code;
  },
  inlineCode: (_state, node: InlineCode) => element('code', {}, [textOf(node.value)]),
  blockquote(state, node: Blockquote): HandlerResult {
    const data = callouts.get(node);
    if (!data) return defaultHandlers.blockquote(state, node);
    const { callout, title } = data;
    const heading =
      title.length > 0
        ? phrasing(state, title)
        : [textOf(callout.type.charAt(0).toUpperCase() + callout.type.slice(1))];
    const fold = callout.fold !== null && { dataFold: callout.fold };
    const result = element('grafo-callout', { dataType: callout.type, ...fold }, [
      element('grafo-callout-title', { ...fold }, heading),
      element('grafo-callout-body', {}, state.wrap(state.all(node), true)),
    ]);
    state.patch(node, result);
    return result;
  },
  listItem(state, node: Parameters<typeof defaultHandlers.listItem>[1], parent) {
    const item = defaultHandlers.listItem(state, node, parent);
    if (typeof node.checked === 'boolean') {
      const checkbox = findCheckbox(item);
      // La línea permite marcar la tarea en el texto de la nota.
      if (checkbox) checkbox.properties['dataLine'] = node.position?.start.line ?? null;
    }
    return item;
  },
};

function phrasing(state: State, children: PhrasingContent[]): HastContent[] {
  return state.all({ type: 'paragraph', children });
}

function findCheckbox(node: HastElement): HastElement | undefined {
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    if (child.tagName === 'input') return child;
    if (child.tagName === 'p') return findCheckbox(child);
  }
  return undefined;
}

/** Quita los identificadores de bloque, `^abc`, y prepara los callouts. */
function prepare(node: Nodes, text: string): { hasHtml: boolean } {
  let hasHtml = node.type === 'html';
  if (node.type === 'blockquote') splitCallout(node, text);
  if ('children' in node) {
    for (const child of node.children) {
      if (child.type === 'paragraph' || child.type === 'heading') {
        const last = child.children.at(-1);
        if (last?.type === 'text') last.value = last.value.replace(BLOCK_ID, '');
      }
      hasHtml = prepare(child, text).hasHtml || hasHtml;
    }
  }
  return { hasHtml };
}

function splitCallout(node: Blockquote, text: string): void {
  const callout = calloutOf(node, text);
  const paragraph = node.children[0];
  if (!callout || paragraph?.type !== 'paragraph') return;

  const title: PhrasingContent[] = [];
  const body: PhrasingContent[] = [];
  let inTitle = true;
  for (const child of paragraph.children) {
    if (!inTitle) body.push(child);
    else if (child.type === 'break') inTitle = false;
    else if (child.type !== 'text') title.push(child);
    else {
      const [first = '', ...rest] = child.value.split(/\r\n|\r|\n/);
      title.push({ ...child, value: first });
      if (rest.length > 0) {
        inTitle = false;
        body.push({ type: 'text', value: rest.join('\n') });
      }
    }
  }
  const marker = title[0];
  if (marker?.type === 'text' && CALLOUT.test(marker.value)) {
    marker.value = marker.value.replace(/^\[![^\]]+\][+-]?[ \t]*/, '');
  } else {
    title.splice(0, title.length, { type: 'text', value: callout.title ?? '' });
  }
  const isEmpty = title.every((child) => child.type === 'text' && child.value.trim() === '');
  callouts.set(node, { callout, title: isEmpty ? [] : title });
  if (body.length > 0) paragraph.children = body;
  else node.children.shift();
}

/** Vuelve a pasar el HTML por la lista blanca: el que devuelve un plugin no es de fiar. */
export function sanitizeHtml(html: string): HastRoot {
  const tree = raw.runSync({ type: 'root', children: [{ type: 'raw', value: html }] });
  removePrefix(tree);
  return sanitize.runSync(tree);
}

/** El saneado antepone su prefijo a los `id`, y estos ya lo llevan. */
function removePrefix(node: HastRoot | HastRoot['children'][number]): void {
  if (node.type === 'element') {
    for (const name of ['id', 'name', 'ariaDescribedBy', 'ariaLabelledBy']) {
      const value = node.properties[name];
      const clean = (text: string | number): string => String(text).replace(ID_PREFIX, '');
      if (typeof value === 'string') node.properties[name] = clean(value);
      else if (Array.isArray(value)) node.properties[name] = value.map(clean);
    }
  }
  if ('children' in node) for (const child of node.children) removePrefix(child);
}

const raw = unified().use(rehypeRaw).freeze();
const sanitize = unified().use(rehypeSanitize, schema).freeze();

export type HastRoot = ReturnType<typeof sanitize.runSync>;

export function renderMarkdown(source: string, labels: RenderLabels): HastRoot {
  const text = source.replace(/^\ufeff/, '');
  const root: Root = parseMarkdown(text);
  const { hasHtml } = prepare(root, text);
  const toHtml = unified().use(remarkRehype, {
    allowDangerousHtml: true,
    // El saneado ya antepone su prefijo a los `id`.
    clobberPrefix: '',
    footnoteLabel: labels.footnotes,
    footnoteBackLabel: labels.footnoteBack,
    handlers,
  });
  const tree = toHtml.runSync(root);
  for (const child of tree.children) {
    if (child.type === 'element' && child.position) {
      child.properties['dataLine'] = child.position.start.line;
    }
  }
  // Interpretar el HTML es lo más lento: solo si la nota lo tiene.
  return sanitize.runSync(hasHtml ? raw.runSync(tree) : tree);
}
