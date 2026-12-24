/** Consultas sobre los enlaces del índice. Solo leen: quien escribe en la bóveda es main. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import type Database from 'better-sqlite3';
import { parseCanvas, rewriteCanvas, serializeCanvas } from '../../shared/canvas';
import {
  createLinkResolver,
  isRelativePathTo,
  type LinkResolver,
  type LinkTarget,
} from '../../shared/links';
import { contextOf, findMentions, mentionPattern } from '../../shared/mentions';
import { parseNote } from '../../shared/parser';
import { CANVAS_EXTENSION, noteNameOf, parentOf, relocatePath } from '../../shared/paths';
import { linkTargetFor, rewriteLinks, type LinkEdit } from '../../shared/rewriteLinks';
import type {
  Excerpt,
  LinkParts,
  LinkSuggestion,
  Mention,
  MentionRef,
  Mentions,
  NoteAlias,
  NoteLinks,
  OutgoingLink,
} from '../../shared/types';

/** Lo que se muestra de una vez en el panel: una nota índice puede tener miles. */
export const MAX_EXCERPTS = 200;
const MENTION_BATCH = 100;

export interface NoteRewrite {
  /** Ruta antes de mover. */
  path: string;
  /** Huella del contenido con el que se ha calculado `text`. */
  version: string;
  text: string;
}

export interface MovePlan {
  rewrites: NoteRewrite[];
  /** Notas con enlaces que habría que cambiar y no se puede. */
  skipped: string[];
}

export interface IndexView {
  root: string;
  database: Database.Database;
  resolver: LinkResolver;
}

interface NoteText {
  text: string;
  version: string;
}

/** `null` si la nota no se puede leer o no es texto UTF-8. */
function readText(root: string, path: string): NoteText | null {
  try {
    const bytes = readFileSync(join(root, path));
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, version: createHash('sha256').update(bytes).digest('hex') };
  } catch {
    return null;
  }
}

export function linksOf({ root, database }: IndexView, path: string): NoteLinks {
  const from = `FROM links JOIN files AS source ON source.id = source_id
    JOIN files AS target ON target.id = target_id
    WHERE target.path = ? AND source.path <> target.path`;
  const total =
    database.prepare<[string], number>(`SELECT count(*) ${from}`).pluck().get(path) ?? 0;
  const rows = database
    .prepare<[string, number], { path: string; line: number; start: number; end: number }>(
      `SELECT source.path, line, start, "end" ${from} ORDER BY source.path, start LIMIT ?`,
    )
    .all(path, MAX_EXCERPTS);
  const texts = new Map<string, string>();
  const items = rows.map((row): Excerpt => {
    const text = texts.get(row.path) ?? readText(root, row.path)?.text ?? '';
    texts.set(row.path, text);
    return { ...row, ...contextOf(text, row.start, row.end) };
  });

  const written = database
    .prepare<[string], OutgoingLink>(
      `SELECT kind, links.target, destination.path FROM links
        JOIN files AS source ON source.id = source_id
        LEFT JOIN files AS destination ON destination.id = target_id
        WHERE source.path = ? AND links.target <> '' ORDER BY start`,
    )
    .all(path);
  const outgoing = new Map<string, OutgoingLink>();
  for (const link of written) {
    if (link.path === path) continue;
    const key = JSON.stringify(link.path ?? [link.target]);
    if (!outgoing.has(key)) outgoing.set(key, link);
  }
  return { backlinks: { items, total }, outgoing: [...outgoing.values()] };
}

function namesOf(database: Database.Database, path: string): string[] {
  const aliases = database
    .prepare<[string], string>(
      'SELECT name FROM aliases JOIN files ON files.id = file_id WHERE path = ?',
    )
    .pluck()
    .all(path);
  return [noteNameOf(path), ...aliases];
}

/** Lee toda la bóveda por lotes, para seguir atendiendo otras consultas entre medias. */
export async function mentionsOf(
  { root, database }: IndexView,
  path: string,
  isCancelled: () => boolean,
): Promise<Mentions> {
  const items: Mention[] = [];
  const pattern = mentionPattern(namesOf(database, path));
  if (pattern === null) return { items, isTruncated: false };
  const notes = database
    .prepare<[string], string>(
      'SELECT path FROM files WHERE is_note = 1 AND path <> ? ORDER BY path',
    )
    .pluck()
    .all(path);
  for (const [index, note] of notes.entries()) {
    if (index % MENTION_BATCH === 0) {
      await setImmediate();
      if (isCancelled()) break;
    }
    const content = readText(root, note);
    if (content === null) continue;
    for (const { start, end, line } of findMentions(content.text, pattern)) {
      if (items.length === MAX_EXCERPTS) return { items, isTruncated: true };
      items.push({
        ...{ path: note, version: content.version, line, start, end },
        ...contextOf(content.text, start, end),
      });
    }
  }
  return { items, isTruncated: false };
}

/** Texto de la nota con la mención convertida en enlace a `path`, o `null` si ya no está ahí. */
export function linkMention(
  { root, database, resolver }: IndexView,
  path: string,
  { path: source, version, start, end }: MentionRef,
): string | null {
  const content = readText(root, source);
  const pattern = mentionPattern(namesOf(database, path));
  if (content?.version !== version || pattern === null) return null;
  const { text } = content;
  const mention = findMentions(text, pattern).find(
    (place) => place.start === start && place.end === end,
  );
  if (!mention) return null;

  const written = text.slice(start, end);
  const link: LinkTarget = { kind: 'wikilink', target: written };
  let inner = written;
  if (resolver(link, source) !== path) {
    const target = linkTargetFor(path, source, { kind: 'wikilink', target: '' }, resolver);
    if (target === null) return null;
    inner = `${target}${mention.inTable ? '\\|' : '|'}${written}`;
  }
  const result = `${text.slice(0, start)}[[${inner}]]${text.slice(end)}`;
  const added = parseNote(result).links.find((candidate) => candidate.start === start);
  return added && resolver(added, source) === path ? result : null;
}

/** Todo lo que se puede enlazar, escrito de la forma más corta que lleva a ese archivo. */
export function suggestLinks({ database, resolver }: IndexView, source: string): LinkSuggestion[] {
  const aliases = new Map<string, string[]>();
  for (const { alias, path } of aliasesOf({ database })) {
    aliases.set(path, [...(aliases.get(path) ?? []), alias]);
  }
  const paths = database
    .prepare<[], string>('SELECT path FROM files ORDER BY is_note DESC, path')
    .pluck()
    .all();
  return paths.flatMap((path) => {
    const insert = linkTargetFor(path, source, { kind: 'wikilink', target: '' }, resolver);
    // Un nombre con estos caracteres no cabe en un wikilink.
    if (insert === null || /[[\]#|^]/.test(insert)) return [];
    return [
      { label: insert, insert, detail: insert.includes('/') ? '' : parentOf(path) },
      ...(aliases.get(path) ?? [])
        .filter((alias) => !/[[\]|]/.test(alias))
        .map((alias) => ({ label: alias, insert: `${insert}|${alias}`, detail: insert })),
    ];
  });
}

export function aliasesOf({ database }: Pick<IndexView, 'database'>): NoteAlias[] {
  return database
    .prepare<[], NoteAlias>(
      'SELECT name AS alias, path FROM aliases JOIN files ON files.id = file_id ORDER BY path',
    )
    .all();
}

/** Rutas de todo lo que no es una nota. */
export function attachmentsOf({ database }: IndexView): string[] {
  return database
    .prepare<[], string>('SELECT path FROM files WHERE is_note = 0 ORDER BY path')
    .pluck()
    .all();
}

export function textsOf({ database }: IndexView, paths: string[]): Record<string, string> {
  const query = database
    .prepare<[string], string>(
      'SELECT body FROM note_text JOIN files ON files.id = note_text.rowid WHERE path = ?',
    )
    .pluck();
  return Object.fromEntries(
    paths.flatMap((path) => {
      const text = query.get(path);
      return text === undefined ? [] : [[path, text]];
    }),
  );
}

export function partsOf(
  { database, resolver }: IndexView,
  source: string,
  target: string,
): LinkParts {
  const path = resolver({ kind: 'wikilink', target }, source);
  const select = (table: string, column: string): string[] =>
    database
      .prepare<[string | null], string>(
        `SELECT ${column} FROM ${table} JOIN files ON files.id = file_id WHERE path = ?
          ORDER BY line`,
      )
      .pluck()
      .all(path);
  return { headings: select('headings', 'text'), blocks: select('blocks', 'name') };
}

/**
 * Qué notas hay que reescribir para que cada enlace siga llevando al mismo archivo cuando `from`
 * pase a `to`. Cubre los enlaces a lo que se mueve, los relativos de las notas movidas y los que
 * por el cambio de nombre pasarían a apuntar a otra nota. En los canvas cambia además las rutas de
 * las tarjetas.
 */
export function planMove(
  { root, database, resolver }: IndexView,
  from: string,
  to: string,
): MovePlan {
  const relocate = (path: string): string => relocatePath(path, from, to);
  const resolve = createLinkResolver({
    files: database.prepare<[], string>('SELECT path FROM files').pluck().all().map(relocate),
    aliases: aliasesOf({ database }).map(({ alias, path }) => ({ alias, path: relocate(path) })),
  });
  const links = database
    .prepare<[], LinkTarget & { start: number; path: string; source: string; hash: string }>(
      `SELECT kind, links.target, start, destination.path, source.path AS source, source.hash
        FROM links JOIN files AS source ON source.id = source_id
        JOIN files AS destination ON destination.id = target_id`,
    )
    .all();

  /** Cómo escribir el enlace tras mover. `undefined` si ya vale, `null` si no hay forma. */
  const targetAfter = (link: LinkTarget, path: string, source: string) => {
    const wanted = relocate(path);
    const newSource = relocate(source);
    // Grafo encontraría igual muchos enlaces de Markdown por el final de su ruta, pero otras
    // aplicaciones no: si la ruta era correcta, tiene que seguir siéndolo.
    const breaksPath =
      link.kind === 'markdown' &&
      isRelativePathTo(path, link.target, source) &&
      !isRelativePathTo(wanted, link.target, newSource);
    if (!breaksPath && resolve(link, newSource) === wanted) return undefined;
    return linkTargetFor(wanted, newSource, link, resolve);
  };

  const edits = new Map<string, { hash: string; edits: LinkEdit[] }>();
  const skipped = new Set<string>();
  for (const { kind, target, start, path, source, hash } of links) {
    const rewritten = targetAfter({ kind, target }, path, source);
    if (rewritten === undefined) continue;
    if (rewritten === null) {
      skipped.add(source);
      continue;
    }
    const note = edits.get(source) ?? { hash, edits: [] };
    note.edits.push({ start, target: rewritten });
    edits.set(source, note);
  }

  const rewrites: NoteRewrite[] = [];
  for (const [path, { hash, edits: changes }] of edits) {
    const content = readText(root, path);
    const text = content?.version === hash ? rewriteLinks(content.text, changes) : null;
    if (text === null) skipped.add(path);
    else rewrites.push({ path, version: hash, text });
  }

  for (const path of attachmentsOf({ root, database, resolver })) {
    if (!CANVAS_EXTENSION.test(path)) continue;
    const content = readText(root, path);
    const canvas = content && parseCanvas(content.text);
    if (!canvas) continue;
    const rewriteText = (text: string): string => {
      const changes: LinkEdit[] = [];
      for (const link of parseNote(text).links) {
        const destination = resolver(link, path);
        const target = destination === null ? undefined : targetAfter(link, destination, path);
        if (target === null) skipped.add(path);
        else if (target !== undefined) changes.push({ start: link.start, target });
      }
      const rewritten = changes.length === 0 ? text : rewriteLinks(text, changes);
      if (rewritten === null) skipped.add(path);
      return rewritten ?? text;
    };
    const data = rewriteCanvas(canvas.data, { path: relocate, text: rewriteText });
    if (data === canvas.data) continue;
    rewrites.push({ path, version: content.version, text: serializeCanvas({ ...canvas, data }) });
  }
  return { rewrites, skipped: [...skipped] };
}
