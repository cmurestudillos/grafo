import { describe, expect, it } from 'vitest';
import { findSection } from './section';

const NOTE = `---
a: 1
---
intro ^uno

# Primero
texto

## Detalle: «A»
a

## Otro
b

# Segundo
## Detalle: «A»
c

- lista
  sigue ^dos
  - dentro
- otra

| t |
| - |

^tres
`;
const heading = (path: string, text = NOTE) => findSection(text, { heading: path, block: null });
const block = (id: string) => findSection(NOTE, { heading: null, block: id });

describe('findSection', () => {
  it('devuelve la nota entera si no se pide una parte', () => {
    expect(findSection(NOTE, { heading: null, block: null })?.text).toBe(NOTE);
  });

  it('llega hasta el siguiente encabezado del mismo nivel', () => {
    expect(heading('primero')).toEqual({
      text: '# Primero\ntexto\n\n## Detalle: «A»\na\n\n## Otro\nb',
      line: 6,
    });
  });

  it('no distingue la puntuación y busca dentro del encabezado anterior', () => {
    expect(heading('Detalle A')).toEqual({ text: '## Detalle: «A»\na', line: 9 });
    expect(heading('Segundo#Detalle A')?.text).toMatch(/^## Detalle: «A»\nc/);
    expect(heading('Segundo#Otro')).toBeNull();
    expect(heading('Otro#Segundo')).toBeNull();
  });

  it('encuentra bloques', () => {
    expect(block('uno')).toEqual({ text: 'intro ^uno', line: 4 });
    expect(block('DOS')?.text).toBe('- lista\n  sigue ^dos\n  - dentro');
    expect(block('tres')?.text).toBe('| t |\n| - |');
    expect(block('nada')).toBeNull();
  });

  it('conserva los saltos de línea de Windows', () => {
    expect(heading('b', '# a\r\n\r\n# b\r\ntexto\r\n')).toEqual({ text: '# b\r\ntexto', line: 3 });
  });
});
