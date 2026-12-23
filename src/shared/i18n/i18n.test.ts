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
  });
});
