import type { Nodes, RootContent } from 'mdast';
import { BLOCK_ID, parseMarkdown, plainText } from '.';
import { foldCase } from '../paths';
import type { LinkText } from './linkText';

export interface Section {
  text: string;
  /** Línea en la que empieza, desde 1. */
  line: number;
}

/**
 * Parte de una nota a la que apunta un enlace: un encabezado con todo lo que cuelga de él, o un
 * bloque. Sin ninguno de los dos, la nota entera. `null` si no existe.
 */
export function findSection(
  text: string,
  { heading, block }: Pick<LinkText, 'heading' | 'block'>,
): Section | null {
  if (heading === null && block === null) return { text, line: 1 };
  // La marca inicial (BOM) no es contenido.
  const source = text.replace(/^\ufeff/, '');
  const { children } = parseMarkdown(source);
  if (block !== null) {
    const node = findBlock(children, block);
    return node && sliceOf(source, node, node);
  }

  const path = (heading ?? '').split('#').map(comparable).filter(Boolean);
  if (path.length === 0) return null;
  let found = -1;
  let level = 0;
  for (const wanted of path) {
    // Cada tramo de `Uno#Dos` se busca dentro del anterior.
    const parent = found === -1 ? 0 : level;
    const next = children.findIndex(
      (node, index) =>
        index > found &&
        node.type === 'heading' &&
        comparable(plainText(node).replace(BLOCK_ID, '')) === wanted,
    );
    const node = children[next];
    if (node?.type !== 'heading') return null;
    const leaves = children
      .slice(found + 1, next)
      .some((between) => between.type === 'heading' && between.depth <= parent);
    if (leaves || node.depth <= parent) return null;
    found = next;
    level = node.depth;
  }
  const end = children.findIndex(
    (node, index) => index > found && node.type === 'heading' && node.depth <= level,
  );
  const first = children[found];
  const last = children.at(end === -1 ? -1 : end - 1);
  return first && last ? sliceOf(source, first, last) : null;
}

/** Los enlaces no conservan la puntuación de los encabezados: `#`, `|` o `:` los romperían. */
function comparable(heading: string): string {
  return foldCase(heading)
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

function findBlock(nodes: readonly Nodes[], id: string): Nodes | null {
  for (const [index, node] of nodes.entries()) {
    if (node.type === 'paragraph' || node.type === 'heading') {
      const last = node.children.at(-1);
      const found = last?.type === 'text' ? BLOCK_ID.exec(last.value) : null;
      if (!found || foldCase(found[1] ?? '') !== foldCase(id)) continue;
      // En una línea propia, el identificador nombra al bloque anterior.
      const isAlone = node.children.length === 1 && last?.type === 'text' && found.index === 0;
      return isAlone ? (nodes[index - 1] ?? null) : node;
    }
    if ('children' in node) {
      const inner = findBlock(node.children, id);
      if (!inner) continue;
      // El identificador del texto de un elemento de lista lo nombra entero.
      return node.type === 'listItem' && inner === node.children[0] ? node : inner;
    }
  }
  return null;
}

function sliceOf(source: string, first: Nodes | RootContent, last: Nodes): Section | null {
  const start = first.position?.start;
  const end = last.position?.end.offset;
  if (start?.offset === undefined || end === undefined) return null;
  const indentation = new RegExp(`^[ \\t>]{1,${Math.max(1, start.column - 1)}}`, 'gm');
  const text = source.slice(start.offset, end);
  return { text: start.column > 1 ? text.replace(indentation, '') : text, line: start.line };
}
