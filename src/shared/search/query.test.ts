import { describe, expect, it } from 'vitest';
import { compileMatcher, parseQuery, type Matcher } from './query';

const word = (value: string): Matcher => ({ kind: 'word', value });
const phrase = (value: string): Matcher => ({ kind: 'phrase', value });
const regex = (value: string): Matcher => ({ kind: 'regex', value });
const isNegated = false;
const any = (matcher: Matcher) => ({ field: 'any', matcher, isNegated });

describe('parseQuery', () => {
  it.each([
    ['', []],
    ['uno  dos', [[any(word('uno')), any(word('dos'))]]],
    ['"uno dos" x', [[any(phrase('uno dos')), any(word('x'))]]],
    ['"sin cerrar', [[any(phrase('sin cerrar'))]]],
    ['"con \\"comillas\\""', [[any(phrase('con "comillas"'))]]],
    ['a b OR c', [[any(word('a')), any(word('b'))], [any(word('c'))]]],
    ['OR a OR', [[any(word('a'))]]],
    ['ORO', [[any(word('ORO'))]]],
    ['/a b\\/[/]c/ d', [[any(regex('a b\\/[/]c')), any(word('d'))]]],
    ['/sin/cerrar', [[any(word('/sin/cerrar'))]]],
    ['-a', [[{ ...any(word('a')), isNegated: true }]]],
    ['a - b', [[any(word('a')), any(word('-')), any(word('b'))]]],
    ['tag:#a/b/', [[{ field: 'tag', tag: 'a/b', isNegated }]]],
    ['-TAG:x', [[{ field: 'tag', tag: 'x', isNegated: true }]]],
    ['tag: a', [[any(word('a'))]]],
    ['path:"mis notas/a"', [[{ field: 'path', matcher: phrase('mis notas/a'), isNegated }]]],
    ['file:/^a/', [[{ field: 'file', matcher: regex('^a'), isNegated }]]],
    ['line:a', [[{ field: 'line', matchers: [word('a')], isNegated }]]],
    [
      'line:(a "b c" /d/) e',
      [
        [
          { field: 'line', matchers: [word('a'), phrase('b c'), regex('d')], isNegated },
          any(word('e')),
        ],
      ],
    ],
    ['line:(a', [[{ field: 'line', matchers: [word('a')], isNegated }]]],
    ['line:() path:', []],
    ['otro:x', [[any(word('otro:x'))]]],
  ])('%s', (text, alternatives) => {
    expect(parseQuery(text)).toEqual({ alternatives, invalidRegex: null });
  });

  it('señala la regex mal escrita', () => {
    expect(parseQuery('a line:(/b(/)').invalidRegex).toBe('b(');
    expect(parseQuery('/a\\-b/').invalidRegex).toBeNull();
  });
});

describe('compileMatcher', () => {
  const found = (matcher: Matcher, text: string, isAnywhere = false): string[] => {
    const pattern = compileMatcher(matcher, isAnywhere);
    return pattern ? [...text.matchAll(pattern)].map(([match]) => match) : [];
  };
  it('una palabra vale por su principio, sin mayúsculas ni tildes', () => {
    expect(found(word('plan'), 'Plan planes explanada')).toEqual(['Plan', 'plan']);
    expect(found(word('cafe'), 'CAFÉ cafe\u0301 café')).toEqual(['CAFÉ', 'cafe\u0301', 'café']);
    expect(found(word('Ñandú'), 'nandu')).toEqual(['nandu']);
    expect(found(word('c++'), 'usa C++ y c')).toEqual(['C++']);
    expect(found(word('が'), 'が か')).toEqual(['が']);
  });
  it('una frase son palabras enteras, aunque cambie de línea', () => {
    expect(found(phrase('el plan'), 'el\nplan, el planes, del plan')).toEqual(['el\nplan']);
  });
  it('en las rutas vale cualquier parte', () => {
    expect(found(word('lan'), 'explanada', true)).toEqual(['lan']);
  });
});
