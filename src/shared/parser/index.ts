import type { Blockquote, Nodes, Root } from 'mdast';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { foldCase } from '../paths';
import { parseFrontmatter } from './frontmatter';
import { splitSubpath, type LinkText } from './linkText';
import { remarkGrafo } from './syntax';

/** Enlace a otro archivo de la bóveda o a la propia nota. Los enlaces web no se incluyen. */
export interface NoteLink extends LinkText {
  /** Los de Markdown, `[texto](ruta.md)`, son relativos a la carpeta de la nota. */
  kind: 'wikilink' | 'markdown';
  embed: boolean;
  /** Posición en el texto, en unidades UTF-16. */
  start: number;
  end: number;
  /** Desde 1. */
  line: number;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export interface Block {
  id: string;
  line: number;
}

export interface Callout {
  /** En minúsculas. */
  type: string;
  title: string | null;
  /** `null` si no se puede plegar. */
  fold: 'open' | 'closed' | null;
  line: number;
}

export interface ParsedNote {
  properties: Record<string, unknown>;
  invalidFrontmatter: boolean;
  aliases: string[];
  /** Sin repetir. Conserva la primera forma escrita de cada tag. */
  tags: string[];
  links: NoteLink[];
  headings: Heading[];
  blocks: Block[];
  callouts: Callout[];
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter)
  // Los `$` sueltos los interpreta `remarkGrafo`, que no los confunde con precios.
  .use(remarkMath, { singleDollarTextMath: false })
  .use(remarkGrafo)
  .freeze();

export const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;
export const CALLOUT = /^\[!([^\]\r\n]+)\]([+-]?)[ \t]*([^\r\n]*)/;
export const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

export function parseMarkdown(text: string): Root {
  return processor.parse(text);
}

export function parseNote(source: string): ParsedNote {
  // Las posiciones cuentan la marca inicial (BOM), pero el parser no debe verla.
  const shift = source.startsWith('\ufeff') ? 1 : 0;
  const text = source.slice(shift);
  const note: ParsedNote = {
    properties: {},
    invalidFrontmatter: false,
    aliases: [],
    tags: [],
    links: [],
    headings: [],
    blocks: [],
    callouts: [],
  };
  const tags = new Map<string, string>();
  const addTag = (tag: string): void => {
    const key = foldCase(tag);
    if (!tags.has(key)) tags.set(key, tag);
  };
  const addLink = (node: Nodes, link: LinkText & Pick<NoteLink, 'kind' | 'embed'>): void => {
    if (link.target === '' && link.heading === null && link.block === null) return;
    const { target, heading, block, alias, kind, embed } = link;
    const { start, end, line } = placeOf(node);
    note.links.push({
      ...{ kind, embed, target, heading, block, alias, line },
      start: start + shift,
      end: end + shift,
    });
  };
  const addUrl = (node: Nodes, url: string, alias: string | null, embed: boolean): void => {
    if (url === '' || EXTERNAL_URL.test(url)) return;
    addLink(node, { kind: 'markdown', embed, alias, ...splitSubpath(decodeUrl(url)) });
  };

  const visit = (node: Nodes): void => {
    switch (node.type) {
      case 'yaml': {
        const base = text.indexOf('\n') + 1;
        const yaml = text.slice(base, base + node.value.length);
        const { properties, invalid, aliases, tags: names, links } = parseFrontmatter(yaml);
        note.properties = properties;
        note.invalidFrontmatter = invalid;
        note.aliases = [...new Set(aliases)];
        names.forEach(addTag);
        for (const { start, end, ...link } of links) {
          note.links.push({
            ...link,
            kind: 'wikilink',
            embed: false,
            start: base + start + shift,
            end: base + end + shift,
            line: text.slice(0, base + start).split('\n').length,
          });
        }
        break;
      }
      case 'wikilink':
        addLink(node, { ...node, kind: 'wikilink' });
        break;
      case 'tag':
        addTag(node.value);
        break;
      case 'link':
        addUrl(node, node.url, plainText(node) || null, false);
        break;
      case 'image':
        addUrl(node, node.url, node.alt || null, true);
        break;
      case 'definition':
        addUrl(node, node.url, null, false);
        break;
      case 'heading':
        note.headings.push({
          level: node.depth,
          text: plainText(node).replace(BLOCK_ID, '').trim(),
          line: placeOf(node).line,
        });
        break;
      case 'blockquote': {
        const callout = calloutOf(node, text);
        if (callout) note.callouts.push(callout);
        break;
      }
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      const last = node.children.at(-1);
      const id = last?.type === 'text' ? BLOCK_ID.exec(last.value)?.[1] : undefined;
      if (id !== undefined) note.blocks.push({ id, line: placeOf(node).line });
    }
    if ('children' in node) node.children.forEach(visit);
  };
  visit(parseMarkdown(text));

  note.tags = [...tags.values()];
  return note;
}

/** `> [!tipo]- Título`. `null` si la cita no es un callout. */
export function calloutOf(node: Blockquote, text: string): Callout | null {
  const first = node.children[0];
  if (first?.type !== 'paragraph') return null;
  const { start, line } = placeOf(first);
  const match = CALLOUT.exec(text.slice(start, placeOf(first).end));
  if (!match) return null;
  const [, type = '', fold, title = ''] = match;
  return {
    type: type.trim().toLowerCase(),
    title: title.trim() || null,
    fold: fold === '+' ? 'open' : fold === '-' ? 'closed' : null,
    line,
  };
}

export function plainText(node: Nodes): string {
  switch (node.type) {
    case 'wikilink':
      return node.alias ?? [node.target, node.heading].filter(Boolean).join(' ');
    case 'tag':
      return `#${node.value}`;
    case 'image':
      return node.alt ?? '';
    case 'break':
      return ' ';
  }
  if ('value' in node) return node.value;
  return 'children' in node ? node.children.map(plainText).join('') : '';
}

function placeOf(node: Nodes): { start: number; end: number; line: number } {
  const { position } = node;
  return {
    start: position?.start.offset ?? 0,
    end: position?.end.offset ?? 0,
    line: position?.start.line ?? 1,
  };
}

export function decodeUrl(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    // Un `%` suelto: se queda como está escrito.
    return url;
  }
}
