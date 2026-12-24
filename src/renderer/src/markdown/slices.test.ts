import { expect, it } from 'vitest';
import { renderMarkdown } from './render';
import { sliceUpTo, slicesOf } from './slices';

const text = Array.from({ length: 1_000 }, (_, i) => `Párrafo ${i}`).join('\n\n');
const tree = renderMarkdown(text, { footnotes: '', footnoteBack: '' });
const slices = slicesOf(tree);

it('los tramos juntos son la nota entera', () => {
  expect(slices.length).toBeGreaterThan(5);
  expect(slices.flatMap(({ children }) => children)).toEqual(tree.children);
  expect(slicesOf({ ...tree, children: [] })).toEqual([]);
});

it('llega hasta la línea pedida', () => {
  expect(sliceUpTo(slices, 1)).toBe(1);
  for (const line of [301, 1_001, 1_999, 5_000]) {
    const shown = slices.slice(0, sliceUpTo(slices, line)).flatMap(({ children }) => children);
    const lines = shown.flatMap((child) =>
      child.type === 'element' ? [Number(child.properties['dataLine'])] : [],
    );
    expect(Math.max(...lines)).toBeGreaterThanOrEqual(Math.min(line, 1_999));
  }
  expect(sliceUpTo([], 1)).toBe(0);
});
