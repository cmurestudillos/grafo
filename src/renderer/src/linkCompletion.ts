/** Autocompletado de `[[nota]]`, `[[nota#encabezado]]` y `[[nota#^bloque]]`. */
import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { parseNote } from '../../shared/parser';
import type { LinkParts } from '../../shared/types';
import { notePath } from './livePreview/widgets';

const OPEN_LINK = /\[\[([^[\]|\r\n]*)$/;
const IN_CODE = /Code|Comment|Math/;

export const linkCompletion: CompletionSource = async (context) => {
  const line = context.state.doc.lineAt(context.pos);
  const written = OPEN_LINK.exec(line.text.slice(0, context.pos - line.from))?.[1];
  if (written === undefined || isInCode(context)) return null;
  const source = context.state.facet(notePath);
  const hash = written.indexOf('#');
  return hash === -1
    ? completeFile(context, source, context.pos - written.length)
    : completePart(context, source, written.slice(0, hash), written.slice(hash + 1));
};

function isInCode({ state, pos }: CompletionContext): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, -1).parent; node; node = node.parent) {
    if (IN_CODE.test(node.name)) return true;
  }
  return IN_CODE.test(syntaxTree(state).resolveInner(pos, -1).name);
}

async function completeFile(
  context: CompletionContext,
  source: string,
  from: number,
): Promise<CompletionResult | null> {
  const reply = await window.grafo.invoke('link:suggest', source);
  if (!reply.ok || context.aborted) return null;
  const options = reply.value.map(({ label, detail, insert }): Completion => ({
    label,
    detail,
    apply: closeWith(insert),
  }));
  return { from, options, validFor: /^[^[\]|#\r\n]*$/ };
}

async function completePart(
  context: CompletionContext,
  source: string,
  target: string,
  part: string,
): Promise<CompletionResult | null> {
  let parts: LinkParts;
  if (target.trim() === '') {
    // La propia nota puede tener encabezados que aún no están en el disco.
    const { headings, blocks } = parseNote(context.state.doc.toString());
    parts = { headings: headings.map(({ text }) => text), blocks: blocks.map(({ id }) => id) };
  } else {
    const reply = await window.grafo.invoke('link:parts', source, target.trim());
    if (!reply.ok || context.aborted) return null;
    parts = reply.value;
  }
  const isBlock = part.startsWith('^');
  // Los encabezados se comparan sin puntuación: estos caracteres romperían el enlace.
  const names = isBlock
    ? parts.blocks
    : parts.headings.map((text) => text.replace(/[[\]#|^\s]+/g, ' ').trim());
  const options = [...new Set(names)]
    .filter((name) => name !== '')
    .map((label): Completion => ({ label, apply: closeWith(label) }));
  return {
    from: context.pos - part.length + (isBlock ? 1 : 0),
    options,
    validFor: isBlock ? /^[A-Za-z0-9-]*$/ : /^[^[\]|#^\r\n]*$/,
  };
}

/** Escribe la sugerencia y deja el cursor detrás de `]]`, que añade si falta. */
function closeWith(insert: string) {
  return (view: EditorView, _completion: Completion, from: number, to: number): void => {
    const isClosed = view.state.sliceDoc(to, to + 2) === ']]';
    view.dispatch({
      changes: { from, to: isClosed ? to + 2 : to, insert: `${insert}]]` },
      selection: { anchor: from + insert.length + 2 },
      userEvent: 'input.complete',
    });
  };
}
