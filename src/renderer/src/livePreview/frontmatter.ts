import type { EditorState } from '@codemirror/state';

/** Final del frontmatter, o 0 si no hay. */
export function frontmatterEnd({ doc }: Pick<EditorState, 'doc'>): number {
  if (!/^\ufeff?---\s*$/.test(doc.line(1).text)) return 0;
  // Un frontmatter más largo no es realista, y así no se recorre toda la nota.
  const last = Math.min(doc.lines, 2_000);
  for (let number = 2; number <= last; number++) {
    const line = doc.line(number);
    if (/^---\s*$/.test(line.text)) return line.to;
  }
  return 0;
}
