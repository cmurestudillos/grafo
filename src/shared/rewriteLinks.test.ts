import { describe, expect, it } from 'vitest';
import { createLinkResolver } from './links';
import { parseNote } from './parser';
import { linkTargetFor, rewriteLinks } from './rewriteLinks';

/** Cambia el destino de todos los enlaces de la nota. */
const rewriteAll = (text: string, target: string): string | null =>
  rewriteLinks(
    text,
    parseNote(text).links.map(({ start }) => ({ start, target })),
  );

describe('rewriteLinks', () => {
  it.each([
    ['simple', 'a [[Vieja]] b', 'a [[Nueva nota]] b'],
    ['alias y encabezado', '[[Vieja#Uno#Dos|texto]]', '[[Nueva nota#Uno#Dos|texto]]'],
    ['bloque y embed', '![[Vieja#^b1]]', '![[Nueva nota#^b1]]'],
    ['espacios', '[[ Vieja |x]]', '[[ Nueva nota |x]]'],
    ['tabla', '| a |\n| - |\n| [[Vieja\\|x]] |', '| a |\n| - |\n| [[Nueva nota\\|x]] |'],
    ['varios', '[[Vieja]] y [[Vieja|b]]', '[[Nueva nota]] y [[Nueva nota|b]]'],
    ['BOM y CRLF', '\ufeffx\r\n[[Vieja]]\r\n', '\ufeffx\r\n[[Nueva nota]]\r\n'],
    ['Markdown', '[t](Vieja.md#Uno "título")', '[t](Nueva%20nota#Uno "título")'],
    ['Markdown con paréntesis', '[t](Vieja(1).md)', '[t](Nueva%20nota)'],
    ['Markdown entre ángulos', '[t](<Vieja vieja.md>)', '[t](<Nueva nota>)'],
    ['codificado', '[t](Vieja%20vieja.md)', '[t](Nueva%20nota)'],
    ['imagen', '![alt [x]](Vieja.png)', '![alt [x]](Nueva%20nota)'],
    ['imagen dentro de un enlace', '[![a](v.png)](b.md)', '[![a](Nueva%20nota)](Nueva%20nota)'],
    ['definición', '[t][r]\n\n[r]: Vieja.md', '[t][r]\n\n[r]: Nueva%20nota'],
    ['código intacto', '`[[Vieja]]` [[Vieja]]', '`[[Vieja]]` [[Nueva nota]]'],
  ])('%s', (_name, text, expected) => {
    expect(rewriteAll(text, 'Nueva nota')).toBe(expected);
  });

  it('respeta las comillas de las propiedades', () => {
    expect(rewriteAll("---\na: '[[Vieja]]'\n---\n", "L'été")).toBe("---\na: '[[L''été]]'\n---\n");
    expect(rewriteAll('---\na: "[[Vieja]]"\n---\n', 'Nueva')).toBe('---\na: "[[Nueva]]"\n---\n');
  });

  it('no cambia nada si el enlace nuevo no se puede escribir', () => {
    expect(rewriteAll('[[Vieja]]', 'con#almohadilla')).toBeNull();
    expect(rewriteAll('[[Vieja]]', 'con]]cierre')).toBeNull();
    expect(rewriteLinks('sin enlaces', [{ start: 0, target: 'x' }])).toBeNull();
  });
});

describe('linkTargetFor', () => {
  const resolve = createLinkResolver({
    files: ['Repe.md', 'a/Repe.md', 'a/Única.md', 'b/c/Nota.md', 'b/Otra.md', 'b/foto.png'],
    aliases: [],
  });
  it.each([
    ['nombre', 'a/Única.md', 'b/Otra.md', 'wikilink', 'x', 'Única'],
    ['extensión', 'a/Única.md', 'b/Otra.md', 'wikilink', 'x.md', 'Única.md'],
    ['ruta', 'a/Única.md', 'b/Otra.md', 'wikilink', 'z/x', 'a/Única'],
    ['ambiguo', 'a/Repe.md', 'b/Otra.md', 'wikilink', 'x', 'a/Repe'],
    ['ambiguo en la raíz', 'Repe.md', 'a/Única.md', 'wikilink', 'x', '/Repe'],
    ['absoluta', 'a/Única.md', 'b/Otra.md', 'wikilink', '/x', '/a/Única'],
    ['relativa', 'b/c/Nota.md', 'b/Otra.md', 'wikilink', './x', './c/Nota'],
    ['Markdown hacia dentro', 'b/c/Nota.md', 'b/Otra.md', 'markdown', 'x.md', 'c/Nota.md'],
    ['Markdown hacia fuera', 'a/Única.md', 'b/c/Nota.md', 'markdown', 'x.md', '../../a/Única.md'],
    ['adjunto', 'b/foto.png', 'a/Única.md', 'wikilink', 'x.png', 'foto.png'],
    ['no existe', 'z.md', 'a/Única.md', 'wikilink', 'x', null],
  ] as const)('%s', (_name, path, source, kind, target, expected) => {
    expect(linkTargetFor(path, source, { kind, target }, resolve)).toBe(expected);
  });
});
