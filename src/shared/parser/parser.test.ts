import { describe, expect, it } from 'vitest';
import { parseNote } from '.';

const link = (text: string) => parseNote(text).links[0];
/** Texto original de cada enlace, según las posiciones que da el parser. */
const slices = (text: string): string[] =>
  parseNote(text).links.map(({ start, end }) => text.slice(start, end));

describe('enlaces', () => {
  it.each([
    ['[[nota]]', { target: 'nota', heading: null, block: null, alias: null }],
    ['[[nota|otro nombre]]', { target: 'nota', heading: null, block: null, alias: 'otro nombre' }],
    ['[[nota#Un título]]', { target: 'nota', heading: 'Un título', block: null, alias: null }],
    ['[[nota#Uno#Dos|x]]', { target: 'nota', heading: 'Uno#Dos', block: null, alias: 'x' }],
    ['[[nota#^abc-1]]', { target: 'nota', heading: null, block: 'abc-1', alias: null }],
    ['[[#Aquí]]', { target: '', heading: 'Aquí', block: null, alias: null }],
    ['[[carpeta/sub/nota]]', { target: 'carpeta/sub/nota' }],
    ['[[con_guiones_bajos_ y *asteriscos*]]', { target: 'con_guiones_bajos_ y *asteriscos*' }],
    ['[[www.ejemplo.com]]', { target: 'www.ejemplo.com' }],
  ])('interpreta %s', (text, expected) => {
    expect(link(text)).toMatchObject({ ...expected, kind: 'wikilink', embed: false });
    expect(parseNote(text).links).toHaveLength(1);
  });

  it('distingue los embeds', () => {
    expect(link('![[foto.png|300]]')).toMatchObject({
      target: 'foto.png',
      alias: '300',
      embed: true,
    });
    expect(link('![[nota#sección]]')).toMatchObject({ heading: 'sección', embed: true });
    expect(link('hola![[nota]]')).toMatchObject({ target: 'nota', embed: true });
  });

  it.each([
    '`[[código]]`',
    '```\n[[código]]\n```',
    '\\[[escapado]]',
    '[[]]',
    '[[ ]]',
    '[[sin cerrar',
    '[[partido\nen dos]]',
    '[web](https://ejemplo.com)',
    '[correo](mailto:a@b.c)',
    '<https://ejemplo.com>',
  ])('no ve enlaces a notas en %j', (text) => {
    expect(parseNote(text).links).toEqual([]);
  });

  it('lee los enlaces de Markdown a archivos', () => {
    expect(link('[el texto](../otra%20nota.md#Secci%C3%B3n)')).toMatchObject({
      kind: 'markdown',
      target: '../otra nota.md',
      heading: 'Sección',
      alias: 'el texto',
    });
    expect(link('![pie](foto.png)')).toMatchObject({ target: 'foto.png', embed: true });
    expect(link('[x](100%.md)')).toMatchObject({ target: '100%.md' });
    expect(link('[ref]: nota.md')).toMatchObject({ target: 'nota.md' });
  });

  it('admite enlaces en tablas, listas, citas y encabezados', () => {
    const text = '| a |\n| - |\n| [[uno\\|x]] |\n\n- [[dos]]\n\n> [[tres]]\n\n# [[cuatro]]\n';
    expect(parseNote(text).links).toMatchObject([
      { target: 'uno', alias: 'x', line: 3 },
      { target: 'dos', line: 5 },
      { target: 'tres', line: 7 },
      { target: 'cuatro', line: 9 },
    ]);
  });

  it('da posiciones exactas con CRLF, emojis, BOM y frontmatter', () => {
    const body = 'aé😀 [[uno]]\r\n\r\ny ![[dos|x]] y [t](tres.md)';
    expect(slices(body)).toEqual(['[[uno]]', '![[dos|x]]', '[t](tres.md)']);
    expect(slices(`\ufeff${body}`)).toEqual(['[[uno]]', '![[dos|x]]', '[t](tres.md)']);
    const properties = '---\r\nrel: "[[cero]]"\r\nlista:\r\n  - \'[[medio|m]]\'\r\n---\r\n';
    const expected = ['[[cero]]', '[[medio|m]]', '[[uno]]', '![[dos|x]]', '[t](tres.md)'];
    expect(slices(properties + body)).toEqual(expected);
    expect(slices(`\ufeff${properties}${body}`)).toEqual(expected);
    expect(parseNote(properties + body).links.map(({ line }) => line)).toEqual([2, 4, 6, 8, 8]);
  });
});

describe('tags', () => {
  it.each([
    ['#uno y #dos/tres', ['uno', 'dos/tres']],
    ['#año2026 #a_b-c #😀 #日本', ['año2026', 'a_b-c', '😀', '日本']],
    ['#Uno #uno', ['Uno']],
    ['**#negrita** y #fin.', ['negrita', 'fin']],
    ['línea\n#segunda', ['segunda']],
    ['- #lista', ['lista']],
    ['| #tabla |\n| - |', ['tabla']],
  ])('encuentra los de %j', (text, expected) => {
    expect(parseNote(text).tags).toEqual(expected);
  });

  it.each([
    '# Título',
    '#123',
    'a#b',
    '\\#escapado',
    '`#codigo`',
    '```\n#codigo\n```',
    '[[nota#titulo]]',
    '[x](nota.md#titulo)',
    'https://ejemplo.com/#ancla',
    '#',
  ])('no ve tags en %j', (text) => {
    expect(parseNote(text).tags).toEqual([]);
  });
});

describe('frontmatter', () => {
  it('lee propiedades, aliases y tags', () => {
    const note = parseNote(
      '---\nfecha: 2026-12-23\naliases: [Uno, "Dos, tres"]\ntags:\n  - a\n  - "#b/c"\n  - 12\n---\n#A #d',
    );
    expect(note.properties['fecha']).toBe('2026-12-23');
    expect(note.aliases).toEqual(['Uno', 'Dos, tres']);
    expect(note.tags).toEqual(['a', 'b/c', 'd']);
    expect(note.invalidFrontmatter).toBe(false);
  });

  it('admite aliases y tags en una sola línea', () => {
    const note = parseNote('---\nalias: Uno, Dos\ntags: a, b c\n---\n');
    expect(note.aliases).toEqual(['Uno', 'Dos']);
    expect(note.tags).toEqual(['a', 'b', 'c']);
  });

  it.each(['---\na: [1\n---\n[[x]]', '---\n- lista\n---\n[[x]]', '---\na: &a [*a]\n---\n[[x]]'])(
    'con %j sigue leyendo el resto de la nota',
    (text) => {
      const note = parseNote(text);
      expect(note.invalidFrontmatter).toBe(true);
      expect(note.links).toHaveLength(1);
    },
  );

  it('solo cuenta al principio, y puede estar vacío', () => {
    expect(parseNote('---\n---\n').invalidFrontmatter).toBe(false);
    expect(parseNote('texto\n\n---\na: 1\n---\n').properties).toEqual({});
  });
});

describe('encabezados, bloques y callouts', () => {
  it('lee los encabezados sin su formato', () => {
    expect(parseNote('# Uno **dos** [[a|b]]\n\ntexto\n\n### Tres ^id').headings).toEqual([
      { level: 1, text: 'Uno dos b', line: 1 },
      { level: 3, text: 'Tres', line: 5 },
    ]);
  });

  it('lee los identificadores de bloque', () => {
    const text = 'párrafo ^uno\n\n- a ^dos\n  - b ^tres\n\n> cita\n\n^cuatro\n\n2^10 y a^b\n';
    expect(parseNote(text).blocks).toEqual([
      { id: 'uno', line: 1 },
      { id: 'dos', line: 3 },
      { id: 'tres', line: 4 },
      { id: 'cuatro', line: 8 },
    ]);
  });

  it('lee los callouts, también anidados', () => {
    const text = '> [!NOTE] Un *título*\n> cuerpo\n>\n> > [!tip]-\n> > x\n\n> cita normal';
    expect(parseNote(text).callouts).toEqual([
      { type: 'note', title: 'Un *título*', fold: null, line: 1 },
      { type: 'tip', title: null, fold: 'closed', line: 4 },
    ]);
  });
});

describe('fórmulas', () => {
  it.each(['$[[a]] #b$', '$$[[a]] #b$$', '$$\n[[a]] #b\n$$', '$\\$ [[a]] #b$'])(
    'no busca enlaces ni tags dentro de %j',
    (text) => {
      expect(parseNote(text)).toMatchObject({ links: [], tags: [] });
    },
  );

  it.each(['cuesta $5 [[a]] #b y $10', '$ [[a]] #b $', '\\$[[a]] #b$', '$5 [[a]] #b'])(
    'no confunde con una fórmula %j',
    (text) => {
      expect(parseNote(text).links).toHaveLength(1);
      expect(parseNote(text).tags).toEqual(['b']);
    },
  );
});
