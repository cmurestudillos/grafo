/** Resolución de enlaces: de lo que se ha escrito a un archivo de la bóveda. */
import type { NoteLink } from './parser';
import { imageTypeOf } from './images';
import { baseNameOf, foldCase, joinPath, NOTE_EXTENSION, parentOf } from './paths';

export type LinkTarget = Pick<NoteLink, 'kind' | 'target'>;

export interface LinkSources {
  /** Rutas de todos los archivos: notas y adjuntos. */
  files: Iterable<string>;
  aliases: Iterable<{ alias: string; path: string }>;
}

/** Devuelve la ruta del archivo enlazado, o `null` si el enlace está roto. */
export type LinkResolver = (link: LinkTarget, source: string) => string | null;

/**
 * No distingue mayúsculas. Entre varias coincidencias gana la de la carpeta de la nota de origen;
 * si no hay, la que está en menos carpetas, y en empate la primera por orden alfabético. Los
 * aliases solo cuentan si ningún archivo coincide.
 */
export function createLinkResolver({ files, aliases }: LinkSources): LinkResolver {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string[]>();
  const byAlias = new Map<string, string[]>();
  for (const path of files) {
    byPath.set(foldCase(path), path);
    add(byName, foldCase(baseNameOf(path)), path);
  }
  for (const { alias, path } of aliases) add(byAlias, foldCase(alias), path);

  /** `path` completo desde la raíz, con la extensión `.md` opcional. */
  const findExact = (path: string): string | undefined => {
    for (const name of spellings(path)) {
      const found = byPath.get(name);
      if (found !== undefined) return found;
    }
    return undefined;
  };

  /** El final de la ruta basta: `ideas/nota` encuentra `2026/ideas/nota.md`. */
  const findByName = (path: string, folder: string): string | undefined => {
    for (const name of spellings(path)) {
      const matches = (byName.get(baseNameOf(name)) ?? []).filter((candidate) =>
        `/${foldCase(candidate)}`.endsWith(`/${name}`),
      );
      if (matches.length > 0) return nearest(matches, folder);
    }
    return undefined;
  };

  return ({ kind, target }, source) => {
    if (target === '') return source;
    const folder = parentOf(source);
    const path = foldCase(target);
    if (path.startsWith('/')) return findExact(path.slice(1)) ?? null;

    const relative = joinRelative(foldCase(folder), path);
    if (/^\.\.?\//.test(path)) return (relative !== null && findExact(relative)) || null;
    if (kind === 'markdown' && relative !== null) {
      const found = findExact(relative);
      if (found !== undefined) return found;
    }
    const byFile = path.includes('/')
      ? (findExact(path) ?? findByName(path, folder))
      : findByName(path, folder);
    if (byFile !== undefined) return byFile;
    const aliased = byAlias.get(path);
    return aliased ? nearest(aliased, folder) : null;
  };
}

/** Si la dirección de un enlace de Markdown es, tal cual, la ruta relativa de `path`. */
export function isRelativePathTo(path: string, target: string, source: string): boolean {
  const relative = joinRelative(foldCase(parentOf(source)), foldCase(target));
  return relative === foldCase(path) || `${relative}.md` === foldCase(path);
}

const ATTACHMENT =
  /\.(?:canvas|pdf|mp3|wav|m4a|ogg|flac|3gp|mp4|webm|mov|mkv|ogv|zip|csv|docx?|xlsx?|pptx?)$/i;

/**
 * Ruta de la nota que hay que crear para que el enlace deje de estar roto: junto a la de origen,
 * salvo que el enlace lleve su propia ruta. `null` si apunta a un adjunto o fuera de la bóveda.
 */
export function newNotePath({ kind, target }: LinkTarget, source: string): string | null {
  if (target === '' || ATTACHMENT.test(target) || imageTypeOf(target) !== null) return null;
  const isFromRoot =
    target.startsWith('/') ||
    (kind === 'wikilink' && target.includes('/') && !/^\.\.?\//.test(target));
  const path = joinRelative(isFromRoot ? '' : parentOf(source), target);
  return path === null || path === '' ? null : `${path.replace(NOTE_EXTENSION, '')}.md`;
}

/** Con extensión se busca primero el archivo tal cual (`foto.png`); sin ella, la nota. */
function spellings(path: string): [string, string] {
  const note = `${path}.md`;
  return /\.[^./\s]+$/.test(path) ? [path, note] : [note, path];
}

function nearest(paths: readonly string[], folder: string): string {
  const rank = (path: string): number => (parentOf(path) === folder ? 0 : path.split('/').length);
  return paths.reduce((best, path) => {
    const difference = rank(path) - rank(best);
    return difference < 0 || (difference === 0 && path < best) ? path : best;
  });
}

/** `null` si la ruta sale de la bóveda. */
function joinRelative(folder: string, path: string): string | null {
  const segments = folder === '' ? [] : folder.split('/');
  for (const segment of path.split('/')) {
    if (segment === '..') {
      if (segments.pop() === undefined) return null;
    } else if (segment !== '.' && segment !== '') segments.push(segment);
  }
  return segments.reduce(joinPath, '');
}

function add(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}
