/**
 * Lenguaje de búsqueda: palabras, `"frases exactas"`, `/regex/`, `tag:`, `path:`, `file:` y
 * `line:(…)`. Un `-` delante excluye. `OR` separa alternativas; lo demás tiene que cumplirse todo.
 */
export interface Matcher {
  /** `word` encuentra el principio de una palabra; `phrase`, palabras enteras. */
  kind: 'word' | 'phrase' | 'regex';
  value: string;
}

export type SearchTerm = { isNegated: boolean } & (
  | { field: 'any' | 'path' | 'file'; matcher: Matcher }
  /** Todos en la misma línea. */
  | { field: 'line'; matchers: Matcher[] }
  /** Sin almohadilla. Incluye los tags anidados. */
  | { field: 'tag'; tag: string }
);

export interface SearchQuery {
  /** Basta con que se cumpla uno; dentro de él, todos los términos. */
  alternatives: SearchTerm[][];
  /** Primera expresión regular mal escrita. */
  invalidRegex: string | null;
}

const OPERATOR = /^(tag|path|file|line):/i;

class Reader {
  position = 0;
  constructor(readonly text: string) {}

  get rest(): string {
    return this.text.slice(this.position);
  }

  get isAtEnd(): boolean {
    return this.position >= this.text.length;
  }

  /** Avanza lo que ocupa la expresión, que debe empezar por `^`. */
  take(pattern: RegExp): RegExpExecArray | null {
    const match = pattern.exec(this.rest);
    if (match) this.position += match[0].length;
    return match;
  }
}

export function parseQuery(text: string): SearchQuery {
  const reader = new Reader(text);
  const alternatives: SearchTerm[][] = [[]];
  while (!reader.isAtEnd) {
    if (reader.take(/^\s+/)) continue;
    if (reader.take(/^OR(?=\s|$)/)) {
      alternatives.push([]);
      continue;
    }
    const isNegated = reader.take(/^-(?=\S)/) !== null;
    const term = readTerm(reader, isNegated);
    if (term) alternatives.at(-1)?.push(term);
  }
  const matchers = alternatives.flat().flatMap((term) => {
    if (term.field === 'tag') return [];
    return term.field === 'line' ? term.matchers : [term.matcher];
  });
  const invalid = matchers.find(({ kind, value }) => kind === 'regex' && !compileRegex(value));
  return {
    alternatives: alternatives.filter((terms) => terms.length > 0),
    invalidRegex: invalid?.value ?? null,
  };
}

/** `null` si está a medio escribir, como `tag:`. */
function readTerm(reader: Reader, isNegated: boolean): SearchTerm | null {
  const field = reader.take(OPERATOR)?.[1]?.toLowerCase();
  if (field === 'tag') {
    const tag = (reader.take(/^"([^"]*)"?/)?.[1] ?? reader.take(/^\S+/)?.[0] ?? '')
      .replace(/^#/, '')
      .replace(/\/+$/, '');
    return tag === '' ? null : { field, tag, isNegated };
  }
  if (field === 'line' && reader.take(/^\(/)) {
    const matchers: Matcher[] = [];
    while (!reader.isAtEnd && !reader.take(/^\s*\)/)) {
      if (reader.take(/^\s+/)) continue;
      const matcher = readMatcher(reader, /^[^\s)]+/);
      if (matcher) matchers.push(matcher);
    }
    return matchers.length === 0 ? null : { field, matchers, isNegated };
  }
  const matcher = readMatcher(reader, /^\S+/);
  if (!matcher) return null;
  if (field === 'line') return { field, matchers: [matcher], isNegated };
  return { field: field === 'path' || field === 'file' ? field : 'any', matcher, isNegated };
}

function readMatcher(reader: Reader, word: RegExp): Matcher | null {
  const phrase = reader.take(/^"((?:\\.|[^"\\])*)"?/);
  if (phrase) {
    const value = (phrase[1] ?? '').replace(/\\(.)/g, '$1').trim();
    return value === '' ? null : { kind: 'phrase', value };
  }
  const regex = reader.take(/^\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+)\/(?=[\s)]|$)/);
  if (regex) return { kind: 'regex', value: regex[1] ?? '' };
  const value = reader.take(word)?.[0];
  return value === undefined ? null : { kind: 'word', value };
}

/** Letra sin tilde y todas sus variantes, para encontrar «café» al buscar «cafe» y al revés. */
const VARIANTS = new Map<string, string>();
for (const [first, last] of [
  [0xc0, 0x24f],
  [0x370, 0x3ff],
  [0x1e00, 0x1fff],
] as const) {
  for (let code = first; code <= last; code++) {
    const letter = String.fromCharCode(code);
    const base = baseOf(letter);
    if (base !== letter.toLowerCase()) VARIANTS.set(base, (VARIANTS.get(base) ?? '') + letter);
  }
}

function baseOf(letter: string): string {
  const [base = letter, mark] = letter.normalize('NFD');
  return (mark !== undefined && /\p{M}/u.test(mark) ? base : letter).toLowerCase();
}

function literalPattern(value: string): string {
  return Array.from(value.normalize('NFC'))
    .map((character) => {
      if (/\s/.test(character)) return '\\s+';
      const base = baseOf(character);
      const variants = VARIANTS.get(base);
      if (variants !== undefined) return `[${base}${variants}]\\p{M}*`;
      const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
      const decomposed = character.normalize('NFD');
      return decomposed === character
        ? escape(character)
        : `(?:${escape(character)}|${escape(decomposed)})`;
    })
    .join('')
    .replace(/(?:\\s\+)+/g, '\\s+');
}

const LETTER = '[\\p{L}\\p{M}\\p{N}]';

/**
 * Expresión que encuentra el texto sin distinguir mayúsculas ni tildes. `null` si la regex del
 * usuario no es válida. Con `isAnywhere` vale también en mitad de una palabra.
 */
export function compileMatcher({ kind, value }: Matcher, isAnywhere = false): RegExp | null {
  if (kind === 'regex') return compileRegex(value);
  const literal = literalPattern(value);
  if (isAnywhere) return new RegExp(literal, 'giu');
  // Si empieza o acaba en un signo, no hay ninguna palabra que respetar por ese lado.
  const before = new RegExp(`^${LETTER}`, 'u').test(value) ? `(?<!${LETTER})` : '';
  const isWhole = kind === 'phrase' && new RegExp(`${LETTER}$`, 'u').test(value);
  return new RegExp(`${before}${literal}${isWhole ? `(?!${LETTER})` : ''}`, 'giu');
}

function compileRegex(source: string): RegExp | null {
  // Con `u` funcionan `\p{L}` y los emojis, pero rechaza escapes innecesarios como `\-`.
  for (const flags of ['gimu', 'gim']) {
    try {
      return new RegExp(source, flags);
    } catch {
      // Se prueba con las reglas menos estrictas.
    }
  }
  return null;
}
