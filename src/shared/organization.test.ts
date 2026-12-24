import { describe, expect, it } from 'vitest';
import { formatDate } from './dates';
import {
  DEFAULT_ORGANIZATION,
  moveBookmark,
  parseOrganization,
  relocateOrganization,
  toggleBookmark,
  type Organization,
} from './organization';
import { dailyNotePath, fillTemplate } from './templates';

const NOW = new Date(2026, 2, 5, 9, 7, 3);

describe('fechas y plantillas', () => {
  it.each([
    ['YYYY-MM-DD', '2026-03-05'],
    ['D/M/YY H:m:s', '5/3/26 9:7:3'],
    ['dddd, D [de] MMMM [de] YYYY', 'jueves, 5 de marzo de 2026'],
    ['YYYY/MM/DD', '2026/03/05'],
  ])('%s', (format, expected) => {
    expect(formatDate(NOW, format, 'es')).toBe(expected);
  });

  it('usa el idioma elegido', () => {
    expect(formatDate(NOW, 'dddd MMMM', 'en')).toBe('Thursday March');
  });

  it('sustituye las variables y respeta lo demás', () => {
    const context = { title: 'Mi $& nota', now: NOW, language: 'es' } as const;
    expect(
      fillTemplate('{{title}} {{date}} {{ time }} {{date:DD.MM}} {{Date}} {{otra}}', context),
    ).toBe('Mi $& nota 2026-03-05 09:07 05.03 2026-03-05 {{otra}}');
  });

  it.each([
    ['', '', '2026-03-05.md'],
    ['/diario/', 'YYYY-MM-DD', 'diario/2026-03-05.md'],
    ['diario', 'YYYY/MM/DD', 'diario/2026/03/05.md'],
    ['', 'HH:mm', null],
    ['', 'YYYY/', null],
    ['../fuera', 'YYYY', null],
  ])('ruta diaria: %s %s', (folder, format, expected) => {
    expect(dailyNotePath({ folder, format }, NOW, 'es')).toBe(expected);
  });
});

describe('organización', () => {
  const value: Organization = {
    bookmarks: [
      { kind: 'note', path: 'a/uno.md' },
      { kind: 'folder', path: 'a' },
      { kind: 'note', path: 'dos.md' },
    ],
    daily: { folder: 'a/diario', format: 'YYYY', template: 'a/p/dia.md' },
    templateFolder: 'a/p',
  };

  it('sigue los cambios de nombre', () => {
    expect(relocateOrganization(value, 'a', 'b')).toEqual({
      bookmarks: [
        { kind: 'note', path: 'b/uno.md' },
        { kind: 'folder', path: 'b' },
        { kind: 'note', path: 'dos.md' },
      ],
      daily: { folder: 'b/diario', format: 'YYYY', template: 'b/p/dia.md' },
      templateFolder: 'b/p',
    });
    expect(relocateOrganization(DEFAULT_ORGANIZATION, 'a', 'b')).toEqual(DEFAULT_ORGANIZATION);
  });

  it('añade, quita y ordena marcadores', () => {
    const [uno, a, dos] = value.bookmarks;
    if (!uno || !a || !dos) throw new Error('faltan datos');
    expect(toggleBookmark([uno, a], dos)).toEqual([uno, a, dos]);
    expect(toggleBookmark([uno, a, dos], a)).toEqual([uno, dos]);
    expect(moveBookmark([uno, a, dos], 0, 3)).toEqual([a, dos, uno]);
    expect(moveBookmark([uno, a, dos], 2, 0)).toEqual([dos, uno, a]);
    expect(moveBookmark([uno, a, dos], 1, 2)).toEqual([uno, a, dos]);
  });

  it('descarta lo dañado', () => {
    expect(parseOrganization(JSON.parse(JSON.stringify(value)))).toEqual(value);
    for (const bad of [null, {}, { ...value, daily: {} }, { ...value, bookmarks: [{}] }]) {
      expect(parseOrganization(bad)).toBeNull();
    }
  });
});
