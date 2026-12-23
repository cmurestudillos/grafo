import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightSpecialChars, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

interface Props {
  /** Contenido cargado del disco. Solo se aplica al cambiar `revision`. */
  text: string;
  revision: number;
  label: string;
  onEdit: (snapshot: () => string) => void;
}

/** Marca las recargas desde el disco, que no son cambios del usuario. */
const fromDisk = Annotation.define<boolean>();

const labelling = new Compartment();

function labelled(label: string) {
  return EditorView.contentAttributes.of({ 'aria-label': label });
}

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-reading)', fontSize: '17px', lineHeight: '1.65' },
  '.cm-content': {
    maxWidth: '760px',
    margin: '0 auto',
    padding: '12px 24px 40vh',
    caretColor: 'var(--accent)',
  },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { background: 'color-mix(in srgb, var(--accent) 26%, transparent)' },
});

const highlighting = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.monospace, fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: '15px' },
  { tag: [tags.link, tags.url], color: 'var(--accent)' },
  { tag: [tags.processingInstruction, tags.quote, tags.meta], color: 'var(--ink-muted)' },
]);

/**
 * CodeMirror unifica los saltos de línea al guardar. Con el separador del propio archivo, los
 * que no coincidan se quedan como caracteres normales y el archivo no cambia sin motivo.
 */
function lineSeparatorOf(text: string): string {
  return text.includes('\r\n') && !/(^|[^\r])\n/.test(text) ? '\r\n' : '\n';
}

export function Editor({ text, revision, label, onEdit }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ text, label, onEdit });

  useEffect(() => {
    latest.current = { text, label, onEdit };
  });

  useEffect(() => {
    if (host.current === null) return;
    const editor = new EditorView({ parent: host.current });
    view.current = editor;
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (editor === null) return;
    const { text: content } = latest.current;
    const separator = lineSeparatorOf(content);

    if (revision > 0 && editor.state.lineBreak === separator) {
      // Como un cambio más, para poder deshacer la recarga y conservar la posición.
      const { anchor } = editor.state.selection.main;
      const insert = editor.state.toText(content);
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert },
        selection: { anchor: Math.min(anchor, insert.length) },
        annotations: fromDisk.of(true),
      });
      return;
    }

    editor.setState(
      EditorState.create({
        doc: content,
        extensions: [
          EditorState.lineSeparator.of(separator),
          EditorView.clipboardInputFilter.of((pasted, state) =>
            pasted.replace(/\r\n?|\n/g, state.lineBreak),
          ),
          history(),
          drawSelection(),
          highlightSpecialChars(),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(highlighting),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          theme,
          labelling.of(labelled(latest.current.label)),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.some((change) => change.annotation(fromDisk))) return;
            // El estado es inmutable: el texto se obtiene solo cuando toca guardar.
            const { state } = update;
            latest.current.onEdit(() => state.sliceDoc());
          }),
        ],
      }),
    );
  }, [revision]);

  useEffect(() => {
    view.current?.dispatch({ effects: labelling.reconfigure(labelled(label)) });
  }, [label]);

  return <div className="editor" ref={host} />;
}
