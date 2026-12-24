/** Búsqueda difusa para el quick switcher y la paleta: basta con escribir algunas letras. */

export interface FuzzyMatch {
  /** Mayor es mejor. */
  score: number;
  /** Posiciones encontradas, para resaltarlas. */
  positions: number[];
}

/** Quita mayúsculas y tildes sin cambiar la longitud: las posiciones valen para el original. */
export function foldForFuzzy(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[^\0-\x7f]/g, (letter) => letter.normalize('NFD').charAt(0))
    .replace(/./gs, (letter) => {
      const lower = letter.toLowerCase();
      return lower.length === 1 ? lower : letter;
    });
}

/** Los dos textos llegan ya con `foldForFuzzy`. Cada palabra de `query` debe aparecer. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const words = query.split(/\s+/).filter(Boolean);
  // Entre resultados parecidos, primero el más corto.
  let score = -Math.min(text.length, 100) / 10;
  const positions = new Set<number>();
  for (const word of words) {
    const found = matchWord(word, text);
    if (!found) return null;
    score += found.score;
    for (const position of found.positions) positions.add(position);
  }
  return { score, positions: [...positions].sort((a, b) => a - b) };
}

const isWordStart = (text: string, position: number): boolean =>
  position === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(position - 1));

function matchWord(word: string, text: string): FuzzyMatch | null {
  let whole = -1;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (whole === -1) whole = at;
    if (!isWordStart(text, at)) continue;
    whole = at;
    break;
  }
  if (whole !== -1) {
    const isExact = word.length === text.length;
    const place = whole === 0 ? 20 : isWordStart(text, whole) ? 10 : 0;
    return {
      score: 100 + place + (isExact ? 20 : 0),
      positions: Array.from({ length: word.length }, (_, index) => whole + index),
    };
  }

  // Letras sueltas en orden. Se prefieren los principios de palabra: «pa» en «Plan anual».
  const positions: number[] = [];
  let score = 40;
  let from = 0;
  for (const letter of word) {
    let next = text.indexOf(letter, from);
    if (next === -1) return null;
    if (next !== from || positions.length === 0) {
      for (let at = next; at !== -1; at = text.indexOf(letter, at + 1)) {
        if (!isWordStart(text, at)) continue;
        // Solo si después sigue cabiendo el resto de la palabra.
        if (hasLetters(text, word.slice(positions.length + 1), at + 1)) next = at;
        break;
      }
    }
    const previous = positions.at(-1);
    if (isWordStart(text, next)) score += 5;
    else if (previous !== undefined) score -= Math.min(next - previous - 1, 10);
    positions.push(next);
    from = next + letter.length;
  }
  return { score, positions };
}

function hasLetters(text: string, letters: string, from: number): boolean {
  let position = from;
  for (const letter of letters) {
    position = text.indexOf(letter, position) + 1;
    if (position === 0) return false;
  }
  return true;
}
