import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { livePreview } from '.';
import { propertiesEnd } from './properties';

const stateOf = (doc: string): EditorState =>
  EditorState.create({ doc, extensions: [markdown(), livePreview] });
const HEAD = '---\na: 1\n---';

function change(doc: string, from: number, to: number, insert: string, userEvent?: string): string {
  const spec = { changes: { from, to, insert }, ...(userEvent && { userEvent }) };
  return stateOf(doc).update(spec).state.doc.toString();
}

describe('propiedades en live preview', () => {
  it.each([
    [`${HEAD}\ntexto`, HEAD.length],
    ['---\n---\n', 7],
    ['texto', 0],
    ['---\na: [\n---\n', 0],
    ['---\nuna línea entre rayas\n---\n', 0],
  ])('sustituye el YAML que se puede leer: %j', (doc, end) => {
    expect(propertiesEnd(stateOf(doc))).toBe(end);
  });

  it('lo escrito no toca el YAML oculto', () => {
    const doc = `${HEAD}\ntexto`;
    const start = HEAD.length + 1;
    expect(change(doc, start, start, 'x', 'input.type')).toBe(`${HEAD}\nxtexto`);
    expect(change(doc, start - 1, start, '', 'delete.backward')).toBe(doc);
    expect(change(doc, 0, 0, 'x', 'input.type')).toBe(doc);
    expect(change(doc, 0, doc.length, '', 'delete.cut')).toBe(`${HEAD}\n`);
  });

  it('al escribir detrás de las propiedades no queda una línea vacía de más', () => {
    const { length } = HEAD;
    const { state } = stateOf(HEAD).update({
      changes: { from: length, insert: 'x' },
      userEvent: 'input.type',
    });
    let replaced = 0;
    for (const set of state.facet(EditorView.decorations)) {
      if (typeof set === 'function') continue;
      set.between(0, length, (_from, to) => {
        replaced = Math.max(replaced, to);
      });
    }
    expect(replaced).toBe(length);
  });

  it('si la nota acaba en las propiedades, escribir añade la línea que falta', () => {
    const { length } = HEAD;
    expect(change(HEAD, length, length, 'x', 'input.type')).toBe(`${HEAD}\nx`);
  });

  it('la tabla, deshacer y los demás paneles sí pueden cambiarlo', () => {
    expect(change(`${HEAD}\n`, 7, 8, '2')).toBe('---\na: 2\n---\n');
    expect(change(`${HEAD}\n`, 7, 8, '2', 'undo')).toBe('---\na: 2\n---\n');
  });
});
