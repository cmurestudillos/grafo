/** Búsqueda global. FTS5 propone candidatas y las expresiones deciden y sitúan los resultados. */
import type Database from 'better-sqlite3';
import { contextOf } from '../../shared/mentions';
import { baseNameOf, foldCase, noteNameOf } from '../../shared/paths';
import {
  compileMatcher,
  parseQuery,
  type Matcher,
  type SearchTerm,
} from '../../shared/search/query';
import type { SearchExcerpt, SearchResults } from '../../shared/types';

export const MAX_NOTES = 100;
export const MAX_LINES = 5;
const MAX_MATCH = 200;

interface Candidate {
  id: number;
  path: string;
}

type Place = [start: number, end: number];

interface Note {
  path: string;
  /** Se lee solo si hace falta. */
  body: () => string;
}

/** `null` si el término no se cumple; si se cumple, dónde está en el texto. */
type Check = (note: Note) => Place[] | null;

export function searchNotes(database: Database.Database, text: string): SearchResults {
  const { alternatives, invalidRegex } = parseQuery(text);
  const results: SearchResults = { notes: [], isTruncated: false };
  if (invalidRegex !== null) return results;
  const read = database
    .prepare<[number], string>('SELECT body FROM note_text WHERE rowid = ?')
    .pluck();
  const seen = new Set<string>();
  for (const terms of alternatives) {
    const checks = terms.flatMap(checkOf);
    for (const { id, path } of candidatesOf(database, terms)) {
      if (seen.has(path)) continue;
      let body: string | undefined;
      const note = { path, body: () => (body ??= read.get(id) ?? '') };
      const places = evaluate(checks, note);
      if (places === null) continue;
      if (results.notes.length === MAX_NOTES) return { ...results, isTruncated: true };
      seen.add(path);
      results.notes.push({ path, ...excerptsOf(note, places) });
    }
  }
  return results;
}

function candidatesOf(database: Database.Database, terms: readonly SearchTerm[]): Candidate[] {
  const conditions = ['is_note = 1'];
  const parameters: string[] = [];
  const words: string[] = [];
  for (const term of terms) {
    if (term.field === 'tag') {
      const key = foldCase(term.tag);
      // Los anidados van de `tag/` a `tag0`, el carácter que sigue a la barra.
      conditions.push(`${term.isNegated ? 'NOT ' : ''}EXISTS (SELECT 1 FROM tags
        WHERE file_id = files.id AND (key = ? OR (key > ? AND key < ?)))`);
      parameters.push(key, `${key}/`, `${key}0`);
    } else if (!term.isNegated && (term.field === 'any' || term.field === 'line')) {
      const matchers = term.field === 'line' ? term.matchers : [term.matcher];
      words.push(...matchers.flatMap(wordsOf));
    }
  }
  if (words.length === 0) {
    return database
      .prepare<string[], Candidate>(
        `SELECT id, path FROM files WHERE ${conditions.join(' AND ')} ORDER BY path`,
      )
      .all(...parameters);
  }
  // Que coincida el nombre pesa más que encontrarlo en el texto.
  return database
    .prepare<string[], Candidate>(
      `SELECT files.id, files.path FROM note_text JOIN files ON files.id = note_text.rowid
        WHERE note_text MATCH ? AND ${conditions.join(' AND ')}
        ORDER BY bm25(note_text, 10.0, 1.0), files.path`,
    )
    .all(words.join(' AND '), ...parameters);
}

/** FTS5 no ve los signos: `C++` propone todo lo que empieza por «c» y después se comprueba. */
function wordsOf({ kind, value }: Matcher): string[] {
  if (kind === 'regex' || !/[\p{L}\p{N}]/u.test(value)) return [];
  const quoted = `"${value.replaceAll('\0', '').replaceAll('"', '""')}"`;
  return [kind === 'word' ? `${quoted}*` : quoted];
}

function checkOf(term: SearchTerm): Check[] {
  // Los tags ya los ha comprobado la consulta.
  if (term.field === 'tag') return [];
  const check = positiveCheckOf(term);
  return [term.isNegated ? (note) => (check(note) === null ? [] : null) : check];
}

function positiveCheckOf(term: Exclude<SearchTerm, { field: 'tag' }>): Check {
  if (term.field === 'line') {
    const patterns = term.matchers.map((matcher) => compiled(matcher));
    return (note) => {
      const places = findLines(note.body(), patterns);
      return places.length > 0 ? places : null;
    };
  }
  if (term.field === 'any') {
    const pattern = compiled(term.matcher);
    return (note) => {
      const places = findPlaces(note.body(), pattern);
      return places.length > 0 || matches(pattern, noteNameOf(note.path)) ? places : null;
    };
  }
  const pattern = compiled(term.matcher, true);
  const textOf = term.field === 'file' ? baseNameOf : (path: string) => path;
  return ({ path }) => (matches(pattern, textOf(path)) ? [] : null);
}

function compiled(matcher: Matcher, isAnywhere = false): RegExp {
  const pattern = compileMatcher(matcher, isAnywhere);
  if (pattern === null) throw new Error('La consulta no se ha validado');
  return pattern;
}

function evaluate(checks: readonly Check[], note: Note): Place[] | null {
  const places: Place[] = [];
  for (const check of checks) {
    const found = check(note);
    if (found === null) return null;
    places.push(...found);
  }
  return places;
}

// Una coincidencia vacía, como la de `a*`, no cuenta.
function next(pattern: RegExp, text: string, from: number): Place | null {
  pattern.lastIndex = from;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0] !== '') return [match.index, match.index + match[0].length];
    pattern.lastIndex = match.index + 1;
  }
  return null;
}

const matches = (pattern: RegExp, text: string): boolean => next(pattern, text, 0) !== null;

const lineEnd = (text: string, from: number): number => {
  const end = text.indexOf('\n', from);
  return end === -1 ? text.length : end;
};

/** La primera de cada línea, y una más de las que se muestran para saber si hay más. */
function findPlaces(text: string, pattern: RegExp): Place[] {
  const places: Place[] = [];
  let from = 0;
  while (places.length <= MAX_LINES && from <= text.length) {
    const place = next(pattern, text, from);
    if (place === null) break;
    places.push(place);
    from = lineEnd(text, place[1]) + 1;
  }
  return places;
}

function findLines(text: string, [first, ...others]: readonly RegExp[]): Place[] {
  const places: Place[] = [];
  if (!first) return places;
  let start = 0;
  while (places.length <= MAX_LINES && start <= text.length) {
    const end = lineEnd(text, start);
    const line = text.slice(start, end);
    const place = next(first, line, 0);
    if (place && others.every((pattern) => matches(pattern, line))) {
      places.push([start + place[0], start + place[1]]);
    }
    start = end + 1;
  }
  return places;
}

function excerptsOf(
  { body }: Note,
  places: Place[],
): { excerpts: SearchExcerpt[]; hasMore: boolean } {
  const excerpts: SearchExcerpt[] = [];
  if (places.length === 0) return { excerpts, hasMore: false };
  const text = body();
  let line = 1;
  let counted = 0;
  let lastLine = 0;
  for (const [start, end] of places.sort((a, b) => a[0] - b[0])) {
    for (let at = text.indexOf('\n', counted); at !== -1 && at < start;) {
      line++;
      counted = at + 1;
      at = text.indexOf('\n', counted);
    }
    if (line === lastLine) continue;
    if (excerpts.length === MAX_LINES) return { excerpts, hasMore: true };
    lastLine = line;
    const { match, ...context } = contextOf(text, start, end);
    excerpts.push({
      ...context,
      line,
      match: match.length > MAX_MATCH ? `${match.slice(0, MAX_MATCH)}…` : match,
    });
  }
  return { excerpts, hasMore: false };
}
