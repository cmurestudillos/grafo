import { describe, expect, it } from 'vitest';
import {
  addListItem,
  addProperty,
  convertProperty,
  mergeProperties,
  readProperties,
  removeListItem,
  removeProperty,
  renameProperty,
  setProperty,
  type TextChange,
} from './editProperties';

const apply = (text: string, change: TextChange | null): string | null =>
  change && text.slice(0, change.from) + change.insert + text.slice(change.to);

const NOTE = `---
# de la casa
título: "Uno"   # comentario
hecho: false
vacía: # nada
puntos:   3.50
fecha: 2024-01-02

tags:
  - uno # primero
  # suelto
  - dos
flujo: [a, "b, c",  d]
texto: |
  hola
  mundo
autor: {nombre: Ana}
---
cuerpo: no tocar
`;

const typesOf = (text: string) =>
  readProperties(text)?.map(({ key, type, value, items }) => [key, type, value || items]);

describe('leer', () => {
  it('deduce el tipo del valor', () => {
    expect(typesOf(NOTE)).toEqual([
      ['título', 'text', 'Uno'],
      ['hecho', 'checkbox', 'false'],
      ['vacía', 'text', []],
      ['puntos', 'number', '3.50'],
      ['fecha', 'date', '2024-01-02'],
      ['tags', 'list', ['uno', 'dos']],
      ['flujo', 'list', ['a', 'b, c', 'd']],
      ['texto', 'complex', '|\n  hola\n  mundo'],
      ['autor', 'complex', '{nombre: Ana}'],
    ]);
  });

  it.each([
    ['sin frontmatter', 'hola\n---\n', []],
    ['vacío', '---\n---\n', []],
    ['solo comentarios', '---\n# a\n---\n', []],
    ['YAML roto', '---\na: [\n---\n', null],
    ['texto suelto', '---\nhola\n---\n', null],
    ['en una línea', '---\n{a: 1}\n---\n', null],
  ])('%s', (_name, text, expected) => {
    expect(readProperties(text)).toEqual(expected);
  });

  it.each([
    ['a: &x 1\nb: *x', ['complex', 'complex']],
    ['a: 1\na: 2', ['complex', 'complex']],
    ['a: "2024-01-02"\nb: 2024-13-40', ['text', 'text']],
    ['a: 1e3\nb: 0x1F\nc: -2', ['complex', 'complex', 'number']],
    ['a:\n  - b: 1', ['complex']],
  ])('%s', (yaml, types) => {
    expect(readProperties(`---\n${yaml}\n---\n`)?.map(({ type }) => type)).toEqual(types);
  });
});

describe('editar solo toca lo suyo', () => {
  it.each<[string, (text: string) => TextChange | null, string, string]>([
    ['texto', (t) => setProperty(t, 'título', 'Dos: "x"'), '"Uno"', '"Dos: \\"x\\""'],
    ['checkbox', (t) => setProperty(t, 'hecho', true), 'hecho: false', 'hecho: true'],
    ['vacía', (t) => setProperty(t, 'vacía', 'algo'), 'vacía: #', 'vacía: algo #'],
    ['número', (t) => setProperty(t, 'puntos', 4), '3.50', '4'],
    ['fecha', (t) => setProperty(t, 'fecha', '2025-05-06', true), '2024-01-02', '2025-05-06'],
    [
      'fecha como texto',
      (t) => setProperty(t, 'fecha', '2025-05-06'),
      '2024-01-02',
      '"2025-05-06"',
    ],
    ['borrar valor', (t) => setProperty(t, 'fecha', null), 'fecha: 2024-01-02', 'fecha:'],
    [
      'añadir a la lista',
      (t) => addListItem(t, 'tags', 'a: b'),
      '  - dos\n',
      '  - dos\n  - "a: b"\n',
    ],
    ['quitar de la lista', (t) => removeListItem(t, 'tags', 0), '  - uno # primero\n', ''],
    ['quitar el último', (t) => removeListItem(t, 'tags', 1), '  - dos\n', ''],
    ['añadir en línea', (t) => addListItem(t, 'flujo', 'e, f'), '  d]', '  d, "e, f"]'],
    ['quitar en línea', (t) => removeListItem(t, 'flujo', 1), '"b, c",  ', ''],
    ['quitar el último en línea', (t) => removeListItem(t, 'flujo', 2), ',  d', ''],
    ['nombre', (t) => renameProperty(t, 'autor', 'a: b'), 'autor:', '"a: b":'],
    ['quitar', (t) => removeProperty(t, 'texto'), 'texto: |\n  hola\n  mundo\n', ''],
    [
      'quitar una lista',
      (t) => removeProperty(t, 'tags'),
      'tags:\n  - uno # primero\n  # suelto\n  - dos\n',
      '',
    ],
    ['añadir', (t) => addProperty(t, 'hecho'), 'Ana}\n', 'Ana}\nhecho 2:\n'],
  ])('%s', (_name, change, before, after) => {
    expect(NOTE.split(before)).toHaveLength(2);
    expect(apply(NOTE, change(NOTE))).toBe(NOTE.replace(before, () => after));
  });

  it('conserva los saltos de línea de Windows y la marca inicial', () => {
    const text = '\ufeff---\r\na: 1\r\nl:\r\n  - x\r\n---\r\nz\r\n';
    expect(apply(text, setProperty(text, 'a', 2))).toBe(text.replace('a: 1', 'a: 2'));
    expect(apply(text, addListItem(text, 'l', 'y'))).toBe(
      text.replace('  - x\r\n', '  - x\r\n  - y\r\n'),
    );
    expect(apply(text, addProperty(text, 'n'))).toBe(text.replace('x\r\n', 'x\r\nn:\r\n'));
    expect(apply(text, removeProperty(text, 'a'))).toBe(text.replace('a: 1\r\n', ''));
  });

  it('una lista vacía se escribe en varias líneas al llenarla', () => {
    const text = '---\nl: []\nm: 1\n---\n';
    const filled = apply(text, addListItem(text, 'l', 'x')) ?? '';
    expect(filled).toBe('---\nl:\n  - x\nm: 1\n---\n');
    expect(apply(filled, removeListItem(filled, 'l', 0))).toBe(text);
  });

  it('crea y quita el frontmatter', () => {
    const created = apply('hola\n', addProperty('hola\n', 'n')) ?? '';
    expect(created).toBe('---\nn:\n---\nhola\n');
    expect(apply(created, removeProperty(created, 'n'))).toBe('hola\n');
    expect(apply('', addProperty('', 'n'))).toBe('---\nn:\n---\n');
  });

  it('no edita lo complejo, lo que no existe ni un YAML roto', () => {
    expect(setProperty(NOTE, 'autor', 'x')).toBeNull();
    expect(setProperty(NOTE, 'nada', 'x')).toBeNull();
    expect(renameProperty(NOTE, 'autor', 'tags')).toBeNull();
    expect(renameProperty(NOTE, 'autor', ' ')).toBeNull();
    expect(addProperty('---\na: [\n---\n', 'n')).toBeNull();
  });
});

it('cambia de tipo solo si no se pierde nada', () => {
  const convert = (yaml: string, type: 'text' | 'list' | 'number' | 'checkbox' | 'date') => {
    const property = readProperties(`---\n${yaml}\n---\n`)?.[0];
    return property && convertProperty(property, type);
  };
  expect(convert('a: hola', 'number')).toBeUndefined();
  expect(convert('a: hola', 'list')).toEqual(['hola']);
  expect(convert('a: "12"', 'number')).toBe(12);
  expect(convert('a: 12', 'text')).toBe('12');
  expect(convert('a: [x, y]', 'text')).toBeUndefined();
  expect(convert('a: [x]', 'text')).toBe('x');
  expect(convert('a:', 'checkbox')).toBe(false);
  expect(convert('a: "2024-01-02"', 'date')).toBe('2024-01-02');
});

it('una plantilla solo añade las propiedades que faltan', () => {
  const template = '---\na: 9\nb:\n  - x\nc: 1 # nota\n---\ncuerpo\n';
  const text = '---\na: 1\n---\nhola';
  expect(apply(text, mergeProperties(text, template))).toBe(
    '---\na: 1\nb:\n  - x\nc: 1 # nota\n---\nhola',
  );
  expect(apply('hola', mergeProperties('hola', template))).toBe(
    '---\na: 9\nb:\n  - x\nc: 1 # nota\n---\nhola',
  );
  expect(mergeProperties('---\na: [\n---\n', template)).toBeNull();
});
