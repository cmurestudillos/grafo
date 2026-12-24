import { describe, expect, it } from 'vitest';
import { createLinkResolver, newNotePath } from './links';

const files = [
  'Inicio.md',
  'Nota.md',
  'a/Nota.md',
  'a/b/Honda.md',
  'c/d/Honda.md',
  'c/Otra.md',
  'c/v1.2.md',
  'img/foto.png',
  'x/Repe.md',
  'w/Repe.md',
  'Cafe\u0301.md',
];
const resolve = createLinkResolver({
  files,
  aliases: [
    { alias: 'Portada', path: 'Inicio.md' },
    { alias: 'Nota', path: 'c/Otra.md' },
  ],
});
const wiki = (target: string, source = 'Inicio.md') =>
  resolve({ kind: 'wikilink', target }, source);
const markdown = (target: string, source: string) => resolve({ kind: 'markdown', target }, source);

describe('createLinkResolver', () => {
  it.each([
    ['por nombre', 'Otra', 'c/Otra.md'],
    ['con extensión', 'Otra.md', 'c/Otra.md'],
    ['sin distinguir mayúsculas', 'OTRA', 'c/Otra.md'],
    ['con otra forma Unicode', 'Caf\u00e9', 'Cafe\u0301.md'],
    ['un nombre con punto', 'v1.2', 'c/v1.2.md'],
    ['un adjunto', 'foto.png', 'img/foto.png'],
    ['por ruta completa', 'a/b/Honda', 'a/b/Honda.md'],
    ['por el final de la ruta', 'd/Honda', 'c/d/Honda.md'],
    ['desde la raíz', '/a/Nota', 'a/Nota.md'],
    ['por alias', 'portada', 'Inicio.md'],
    ['la propia nota', '', 'Inicio.md'],
  ])('resuelve %s', (_case, target, expected) => {
    expect(wiki(target)).toBe(expected);
  });

  it.each(['No existe', 'z/Nota', '/Otra', '../fuera', 'foto'])('da por roto %s', (target) => {
    expect(wiki(target)).toBeNull();
  });

  it('entre homónimas elige la de la misma carpeta y después la de ruta más corta', () => {
    expect(wiki('Nota', 'a/x.md')).toBe('a/Nota.md');
    expect(wiki('Nota', 'c/x.md')).toBe('Nota.md');
    expect(wiki('Repe')).toBe('w/Repe.md');
  });

  it('un archivo gana a un alias', () => {
    expect(wiki('Nota', 'c/Otra.md')).toBe('Nota.md');
  });

  it('los enlaces de Markdown son relativos a la nota', () => {
    expect(markdown('b/Honda.md', 'a/x.md')).toBe('a/b/Honda.md');
    expect(markdown('../Nota.md', 'a/x.md')).toBe('Nota.md');
    expect(markdown('../../Nota.md', 'a/x.md')).toBeNull();
    expect(markdown('Otra.md', 'a/x.md')).toBe('c/Otra.md');
  });
});

describe('newNotePath', () => {
  it.each([
    ['wikilink', 'Idea', 'a/Idea.md'],
    ['wikilink', 'v1.2', 'a/v1.2.md'],
    ['wikilink', 'Idea.md', 'a/Idea.md'],
    ['wikilink', 'c/Idea', 'c/Idea.md'],
    ['wikilink', '/Idea', 'Idea.md'],
    ['wikilink', '../Idea', 'Idea.md'],
    ['markdown', 'c/Idea.md', 'a/c/Idea.md'],
    ['wikilink', '../../Idea', null],
    ['wikilink', 'foto.png', null],
    ['wikilink', 'informe.pdf', null],
    ['wikilink', '', null],
  ] as const)('%s %s', (kind, target, expected) => {
    expect(newNotePath({ kind, target }, 'a/Nota.md')).toBe(expected);
  });
});
