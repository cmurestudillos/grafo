/** Menciones sin enlazar: el nombre de una nota escrito como texto normal en otra. */
import type { Nodes } from 'mdast';
import { parseMarkdown } from './parser';

export interface MentionPlace {
  start: number;
  end: number;
  /** Desde 1. */
  line: number;
  /** En una tabla, el separador del alias se escribe `\|`. */
  inTable: boolean;
}

/** Texto que rodea a un enlace o a una mención, en su misma línea. */
export interface Context {
  before: string;
  match: string;
  after: string;
}

const MAX_CONTEXT = 90;

/** Encuentra los nombres como palabras completas, sin distinguir mayúsculas. */
export function mentionPattern(names: readonly string[]): RegExp | null {
  const forms = names.flatMap((name) => [name.normalize('NFC'), name.normalize('NFD')]);
  const escaped = [...new Set(forms)]
    .filter((name) => name.trim() !== '')
    // El más largo primero: «Plan anual» antes que «Plan».
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
  if (escaped.length === 0) return null;
  const letter = '\\p{L}\\p{M}\\p{N}_';
  // `^nombre` es un identificador de bloque.
  return new RegExp(`(?<![${letter}^])(?:${escaped.join('|')})(?![${letter}])`, 'giu');
}

/** Solo mira el texto: ni enlaces, ni código, ni fórmulas, ni propiedades. */
export function findMentions(source: string, pattern: RegExp): MentionPlace[] {
  // Casi ninguna nota menciona a otra: así no se interpretan todas.
  if (source.search(pattern) === -1) return [];
  const shift = source.startsWith('\ufeff') ? 1 : 0;
  const text = source.slice(shift);
  const found: MentionPlace[] = [];
  const visit = (node: Nodes, inTable: boolean): void => {
    if (node.type === 'link' || node.type === 'linkReference') return;
    if (node.type === 'text') {
      const start = node.position?.start.offset ?? 0;
      const line = node.position?.start.line ?? 1;
      const raw = text.slice(start, node.position?.end.offset ?? start);
      for (const { index, 0: match } of raw.matchAll(pattern)) {
        found.push({
          start: start + index + shift,
          end: start + index + match.length + shift,
          line: line + raw.slice(0, index).split('\n').length - 1,
          inTable,
        });
      }
    }
    if ('children' in node) {
      for (const child of node.children) visit(child, inTable || node.type === 'table');
    }
  };
  visit(parseMarkdown(text), false);
  return found;
}

export function contextOf(text: string, start: number, end: number): Context {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nextLine = text.indexOf('\n', end);
  const before = text.slice(lineStart, start).trimStart();
  const after = text.slice(end, nextLine === -1 ? text.length : nextLine).trimEnd();
  return {
    before: before.length > MAX_CONTEXT ? `…${before.slice(-MAX_CONTEXT)}` : before,
    match: text.slice(start, end),
    after: after.length > MAX_CONTEXT ? `${after.slice(0, MAX_CONTEXT)}…` : after,
  };
}
