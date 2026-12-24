import type { ChangeSpec, Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

const TASK = /^((?:[ \t]|>)*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+\[)([ \t]|[xX])\](?=\s|$)/;

/** Cambio que marca o desmarca la tarea de una línea. `null` si no hay ninguna. */
export function taskChange(doc: Text, line: number): ChangeSpec | null {
  if (line < 1 || line > doc.lines) return null;
  const { from, text } = doc.line(line);
  const [, before, mark] = TASK.exec(text) ?? [];
  if (before === undefined || mark === undefined) return null;
  const at = from + before.length;
  return { from: at, to: at + 1, insert: /x/i.test(mark) ? ' ' : 'x' };
}

export function toggleTask(view: EditorView, line: number): void {
  const changes = taskChange(view.state.doc, line);
  if (changes) view.dispatch({ changes, userEvent: 'input' });
}
