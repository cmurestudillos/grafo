import { describe, expect, it } from 'vitest';
import { contextOf, findMentions, mentionPattern } from './mentions';

function mentions(text: string, ...names: string[]): string[] {
  const pattern = mentionPattern(names);
  if (pattern === null) return [];
  return findMentions(text, pattern).map(
    ({ start, end, line }) => `${line}:${text.slice(start, end)}`,
  );
}

describe('findMentions', () => {
  it('encuentra palabras completas, sin distinguir mayúsculas ni forma de las tildes', () => {
    expect(mentions('Plan, planes y PLAN\nplan', 'Plan')).toEqual(['1:Plan', '1:PLAN', '2:plan']);
    expect(mentions('un cafe\u0301 y un café', 'Café')).toEqual(['1:cafe\u0301', '1:café']);
    expect(mentions('ver C++ (uno)', 'C++')).toEqual(['1:C++']);
  });

  it('prefiere el nombre más largo', () => {
    expect(mentions('el plan anual', 'Plan', 'Plan anual')).toEqual(['1:plan anual']);
  });

  it('no mira enlaces, código, fórmulas, propiedades ni tags', () => {
    const text = [
      '---',
      'título: Plan',
      '---',
      '[[Plan]] [Plan](x.md) `Plan` $Plan$ #Plan',
      '',
      '```',
      'Plan',
      '```',
      'texto ^Plan',
    ].join('\n');
    expect(mentions(text, 'Plan')).toEqual([]);
  });

  it('cuenta la marca inicial y reconoce las tablas', () => {
    const text = '\ufeff| a |\n| - |\n| Plan |';
    const pattern = mentionPattern(['Plan']);
    const [found] = pattern ? findMentions(text, pattern) : [];
    expect(found).toMatchObject({ inTable: true, line: 3 });
    expect(text.slice(found?.start, found?.end)).toBe('Plan');
  });

  it('sin nombres no busca nada', () => {
    expect(mentionPattern([' '])).toBeNull();
  });
});

describe('contextOf', () => {
  it('se queda en la línea y recorta las largas', () => {
    expect(contextOf('uno\n  dos TRES cuatro\ncinco', 10, 14)).toEqual({
      before: 'dos ',
      match: 'TRES',
      after: ' cuatro',
    });
    const { before, after } = contextOf(`${'a'.repeat(200)}X${'b'.repeat(200)}`, 200, 201);
    expect([before.length, after.length]).toEqual([91, 91]);
  });
});
