import { describe, expect, it } from 'vitest';
import { languageFromLocale, messagesFor } from '.';

describe('i18n', () => {
  it.each([
    ['es', 'es'],
    ['es-MX', 'es'],
    ['en-GB', 'en'],
    ['fr', 'en'],
    ['est', 'en'],
  ])('elige el idioma para %s', (locale, expected) => {
    expect(languageFromLocale(locale)).toBe(expected);
  });

  it('distingue singular y plural', () => {
    expect(messagesFor('es').noteCount(1)).toBe('1 nota');
    expect(messagesFor('es').noteCount(0)).toBe('0 notas');
    expect(messagesFor('en').noteCount(10_000)).toBe('10,000 notes');
    const stats = { notes: 1, links: 1, brokenLinks: 1, tags: 2 };
    expect(messagesFor('es').indexStats(stats)).toBe('1 enlace · 1 roto · 2 tags');
    expect(messagesFor('en').indexStats(stats)).toBe('1 link · 1 broken · 2 tags');
  });
});
