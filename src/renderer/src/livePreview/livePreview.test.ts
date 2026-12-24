import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../../shared/parser';
import { decorateInline, findBlocks, livePreview } from '.';
import { noteSyntax } from './syntax';
import { taskChange } from './tasks';

function stateOf(doc: string): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, extensions: noteSyntax }), livePreview],
  });
  ensureSyntaxTree(state, doc.length, 5_000);
  return state;
}

/** Nombres de los nodos con el texto que ocupan. */
function nodes(doc: string, name: string): string[] {
  const found: string[] = [];
  ensureSyntaxTree(stateOf(doc), doc.length, 5_000)?.iterate({
    enter: (node) => {
      if (node.name === name) found.push(doc.slice(node.from, node.to));
    },
  });
  return found;
}

/** Texto que queda a la vista cuando el cursor no está en la nota. */
function visibleText(doc: string): string {
  const state = stateOf(doc);
  let text = doc;
  const hidden = decorateInline(state, [{ from: 0, to: doc.length }])
    .filter(({ from, to }) => from < to)
    .map(({ from, to, value }) => ({ from, to, spec: value.spec as { class?: string } }))
    .filter(({ spec }) => spec.class === undefined)
    .sort((a, b) => b.from - a.from);
  for (const { from, to } of hidden) text = text.slice(0, from) + text.slice(to);
  return text;
}

describe('sintaxis del editor', () => {
  it('reconoce la sintaxis propia', () => {
    expect(nodes('[[a|b]] y ![[c]] y [web](x)', 'Wikilink')).toEqual(['[[a|b]]', '![[c]]']);
    expect(nodes('a #uno/dos, #123 b#c `#d`', 'HashTag')).toEqual(['#uno/dos']);
    expect(nodes('a[^1]', 'FootnoteReference')).toEqual(['[^1]']);
    expect(nodes('a\n$$\nx\n\ny\n$$\nb', 'BlockMath')).toEqual(['$$\nx\n\ny\n$$']);
  });

  it.each(['$[[a]]$', '$$ [[a]] $$', '$5 [[a]] y $10', '$ [[a]] $', '`[[a]]`', '\\$[[a]]$'])(
    'coincide con el parser de las notas en %j',
    (text) => {
      expect(nodes(text, 'Wikilink')).toHaveLength(parseNote(text).links.length);
    },
  );
});

describe('live preview', () => {
  it('encuentra los bloques que se pintan enteros', () => {
    const doc =
      'a\n\n```js\nx\n```\n\n> cita\n\n> [!tip] b\n> c\n\n| a |\n| - |\n\n$$\nx\n$$\n\n- ```\n  y\n  ```';
    const found = findBlocks(stateOf(doc)).map(({ from, to }) => doc.slice(from, to));
    expect(found).toEqual(['```js\nx\n```', '> [!tip] b\n> c', '| a |\n| - |', '$$\nx\n$$']);
  });

  it.each([
    ['## Título', 'Título'],
    ['**a** *b* ~~c~~ `d`', 'a b c d'],
    ['[[nota]] [[nota|alias]] [[nota#parte]]', 'nota alias nota#parte'],
    ['[texto](https://e.com) [sin destino]', 'texto [sin destino]'],
    ['> cita\n> más', 'cita\nmás'],
    ['a \\* b', 'a * b'],
    ['---\na: **b**\n---\n**c**', '---\na: **b**\n---\nc'],
  ])('oculta las marcas de %j', (doc, expected) => {
    expect(visibleText(doc)).toBe(expected);
  });
});

it('se puede activar y desactivar con la nota abierta', () => {
  const mode = new Compartment();
  let state = EditorState.create({ doc: '$$\nx\n$$', extensions: mode.of([]) });
  for (const extension of [livePreview, [], livePreview]) {
    state = state.update({ effects: mode.reconfigure(extension) }).state;
  }
  expect(state.doc.toString()).toBe('$$\nx\n$$');
});

describe('taskChange', () => {
  const toggle = (doc: string, line = 1): string => {
    const state = EditorState.create({ doc });
    const changes = taskChange(state.doc, line);
    return changes ? state.update({ changes }).state.doc.toString() : doc;
  };

  it('marca y desmarca solo la línea indicada', () => {
    expect(toggle('- [ ] a\n- [ ] b', 2)).toBe('- [ ] a\n- [x] b');
    expect(toggle('> - [X] a')).toBe('> - [ ] a');
    expect(toggle('  1. [ ] a')).toBe('  1. [x] a');
  });

  it('no toca lo que no es una tarea', () => {
    for (const doc of ['[ ] a', '- [ ]a', '- a [ ] b', '']) expect(toggle(doc)).toBe(doc);
    expect(toggle('- [ ] a', 9)).toBe('- [ ] a');
  });
});
