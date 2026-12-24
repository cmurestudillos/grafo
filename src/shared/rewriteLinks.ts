/** Escritura de enlaces: cómo nombrar un archivo y cómo cambiar el destino de un enlace escrito. */
import type { LinkResolver, LinkTarget } from './links';
import { decodeUrl, parseNote, type NoteLink } from './parser';
import { baseNameOf, NOTE_EXTENSION, parentOf } from './paths';

export interface LinkEdit {
  /** Posición del enlace en el texto, la misma que da `parseNote`. */
  start: number;
  /** Destino nuevo, sin codificar. */
  target: string;
}

interface Replacement {
  from: number;
  to: number;
  text: string;
}

const FRONTMATTER = /^\ufeff?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * Texto que enlaza a `path` desde `source`. Conserva la forma de `original`: ruta absoluta,
 * relativa o solo el nombre, y con o sin `.md`. Si esa forma lleva a otro archivo, usa la ruta
 * completa. `null` si ninguna sirve.
 */
export function linkTargetFor(
  path: string,
  source: string,
  original: LinkTarget,
  resolve: LinkResolver,
): string | null {
  const { kind, target } = original;
  const spelled = NOTE_EXTENSION.test(target) ? path : path.replace(NOTE_EXTENSION, '');
  const relative = relativePath(parentOf(source), spelled);
  const dotted = relative.startsWith('../') ? relative : `./${relative}`;

  let preferred: string[];
  if (target.startsWith('/')) preferred = [];
  else if (/^\.\.?\//.test(target)) preferred = [dotted];
  else if (kind === 'markdown') preferred = [relative, dotted];
  else preferred = target.includes('/') ? [spelled] : [baseNameOf(spelled), spelled];

  const candidates = [...preferred, `/${spelled}`, `/${path}`];
  return (
    candidates.find((candidate) => resolve({ kind, target: candidate }, source) === path) ?? null
  );
}

function relativePath(folder: string, path: string): string {
  const from = folder === '' ? [] : folder.split('/');
  const to = path.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/**
 * Cambia el destino de los enlaces indicados y nada más: alias, encabezado y formato quedan igual.
 * Vuelve a leer el resultado para comprobarlo; `null` si algún enlace no queda como se pide.
 */
export function rewriteLinks(text: string, edits: readonly LinkEdit[]): string | null {
  const { links } = parseNote(text);
  const targets = new Map(edits.map(({ start, target }) => [start, target]));
  const propertiesEnd = FRONTMATTER.exec(text)?.[0].length ?? 0;

  const replacements: Replacement[] = [];
  for (const link of links) {
    const target = targets.get(link.start);
    if (target === undefined) continue;
    const replacement =
      link.kind === 'wikilink'
        ? replaceWikilink(text, link, target, link.start < propertiesEnd)
        : replaceUrl(text, link, target);
    if (replacement === null) return null;
    replacements.push(replacement);
  }
  if (replacements.length !== targets.size) return null;

  let result = text;
  for (const { from, to, text: inserted } of replacements.sort((a, b) => b.from - a.from)) {
    result = result.slice(0, from) + inserted + result.slice(to);
  }
  const written = parseNote(result).links;
  const isExpected =
    written.length === links.length &&
    links.every((link, index) => {
      const now = written[index];
      return (
        now?.target === (targets.get(link.start) ?? link.target) &&
        now.heading === link.heading &&
        now.block === link.block &&
        now.kind === link.kind
      );
    });
  return isExpected ? result : null;
}

function replaceWikilink(
  text: string,
  { start, end }: NoteLink,
  target: string,
  isProperty: boolean,
): Replacement {
  const open = text.indexOf('[[', start) + 2;
  const content = text.slice(open, end - 2);
  const pipe = content.indexOf('|');
  const destination = pipe === -1 ? content : content.slice(0, pipe).replace(/\\$/, '');
  const hash = destination.indexOf('#');
  const written = hash === -1 ? destination : destination.slice(0, hash);
  const from = open + (written.length - written.trimStart().length);
  const quote = isProperty ? text.slice(0, start).trimEnd().at(-1) : undefined;
  return { from, to: from + written.trim().length, text: escapeYaml(target, quote) };
}

function escapeYaml(value: string, quote: string | undefined): string {
  if (quote === "'") return value.replaceAll("'", "''");
  if (quote === '"') return value.replace(/["\\]/g, '\\$&');
  return value;
}

/** `[texto](ruta "título")`, `![texto](ruta)` o `[texto]: ruta`. */
function replaceUrl(text: string, link: NoteLink, target: string): Replacement | null {
  const raw = text.slice(link.start, link.end);
  // Desde el final: el texto del enlace puede llevar dentro otro enlace o una imagen.
  for (const { index } of [...raw.matchAll(/\][(:]/g)].reverse()) {
    const offset = index + 2 + (/^\s*/.exec(raw.slice(index + 2))?.[0].length ?? 0);
    const isAngled = raw[offset] === '<';
    const first = isAngled ? offset + 1 : offset;
    const pattern = isAngled ? /^(?:\\.|[^\\<>#\r\n])*/ : /^(?:\\.|[^\\\s#])*/;
    let written = pattern.exec(raw.slice(first))?.[0] ?? '';
    if (!isAngled && raw[index + 1] === '(') written = untilClosing(written);
    const plain = written.replace(/\\([!-/:-@[-`{-~])/g, '$1').replaceAll('&amp;', '&');
    if (decodeUrl(plain).trim() !== link.target) continue;
    const from = link.start + first;
    return { from, to: from + written.length, text: encodeTarget(target, isAngled) };
  }
  return null;
}

/** Corta en el paréntesis que cierra el enlace. Los que están emparejados son de la ruta. */
function untilClosing(written: string): string {
  let depth = 0;
  for (let index = 0; index < written.length; index++) {
    const character = written[index];
    if (character === '\\') index++;
    else if (character === '(') depth++;
    else if (character === ')' && depth-- === 0) return written.slice(0, index);
  }
  return written;
}

/** Codifica solo lo que rompería el enlace: las tildes se quedan legibles. */
function encodeTarget(target: string, isAngled: boolean): string {
  const unsafe = isAngled ? /[%#?<>\\&|]/g : /[\s%#?<>\\&|()"]/g;
  return target.replace(
    unsafe,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
}
