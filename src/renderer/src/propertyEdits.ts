import { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { addProperty, type TextChange } from '../../shared/editProperties';
import { frontmatterEnd } from './livePreview/frontmatter';

/** Propiedad recién creada, cuyo nombre debe recibir el foco en ese editor. */
let created: { view: EditorView; key: string } | null = null;

export function takeCreated(view: EditorView, key: string): boolean {
  if (created?.view !== view || created.key !== key) return false;
  created = null;
  return true;
}

/** Lo que hace falta para editar las propiedades: el frontmatter o, si no hay, la primera línea. */
export function headOf({ state }: EditorView): string {
  const { doc } = state;
  return doc.sliceString(0, frontmatterEnd(state) || Math.min(doc.length, doc.line(1).to + 1));
}

/** Cambia un trozo de la nota como si se hubiera escrito. Devuelve si había algo que cambiar. */
export function applyChange(view: EditorView, change: TextChange | null): boolean {
  if (change === null) return false;
  const { from, to, insert } = change;
  // Como texto suelto, CodeMirror solo reconocería el salto de línea propio de la nota.
  view.dispatch({ changes: { from, to, insert: Text.of(insert.split('\n')) } });
  return true;
}

export function createProperty(view: EditorView, name: string, isTable: boolean): void {
  const change = addProperty(headOf(view), name);
  if (change === null) return;
  created = isTable ? { view, key: change.key } : null;
  applyChange(view, change);
  if (isTable) return;
  // En modo fuente no hay tabla: se deja el nombre seleccionado.
  const anchor = change.from + change.insert.lastIndexOf(change.key);
  view.dispatch({
    selection: { anchor, head: anchor + change.key.length },
    scrollIntoView: true,
  });
  view.focus();
}
