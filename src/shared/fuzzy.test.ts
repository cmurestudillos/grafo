import { describe, expect, it } from 'vitest';
import { foldForFuzzy, fuzzyMatch } from './fuzzy';

const match = (query: string, text: string) => fuzzyMatch(foldForFuzzy(query), foldForFuzzy(text));
const rank = (query: string, ...texts: string[]): string[] =>
  texts
    .map((text) => ({ text, score: match(query, text)?.score ?? -Infinity }))
    .filter(({ score }) => score > -Infinity)
    .sort((a, b) => b.score - a.score)
    .map(({ text }) => text);

describe('fuzzyMatch', () => {
  it('ordena: exacto, principio, palabra, dentro y letras sueltas', () => {
    expect(rank('plan', 'p-l-a-n', 'Explanada', 'Mi plan', 'Planes', 'Plan', 'Otra')).toEqual([
      'Plan',
      'Planes',
      'Mi plan',
      'Explanada',
      'p-l-a-n',
    ]);
  });

  it('encuentra iniciales y palabras en otro orden', () => {
    expect(match('pa', 'Plan anual')?.positions).toEqual([0, 5]);
    expect(match('anual plan', 'Plan anual')).not.toBeNull();
    expect(match('plna', 'Plan')).toBeNull();
  });

  it('no distingue tildes y conserva las posiciones', () => {
    expect(foldForFuzzy('Canción İ')).toHaveLength('Canción İ'.length);
    expect(match('cion', 'CanCIÓN')?.positions).toEqual([3, 4, 5, 6]);
  });

  it('sin consulta vale todo', () => {
    expect(match('', 'x')?.positions).toEqual([]);
  });
});
