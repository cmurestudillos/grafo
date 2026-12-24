import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightSpecialChars, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { imageExtensionOf } from '../../shared/images';
import { findSection } from '../../shared/parser/section';
import type { EditorMode } from '../../shared/types';
import { linkCompletion } from './linkCompletion';
import { livePreview, syncFocus } from './livePreview';
import { noteSyntax } from './livePreview/syntax';
import { toggleTask } from './livePreview/tasks';
import { notePath } from './livePreview/widgets';
import { MarkdownView } from './markdown/MarkdownView';
import { useAppStore, type Jump } from './store';

interface Props {
  /** Contenido cargado del disco. Solo se aplica al cambiar `revision`. */
  text: string;
  revision: number;
  label: string;
  completionsLabel: string;
  path: string;
  mode: EditorMode;
  /** Parte de la nota que hay que mostrar. */
  jump: Jump | null;
  onEdit: (snapshot: () => string) => void;
}

/** Marca las recargas desde el disco, que no son cambios del usuario. */
const fromDisk = Annotation.define<boolean>();

const labelling = new Compartment();
const previewing = new Compartment();
const locating = new Compartment();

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

/** Guarda las imágenes y las enlaza donde está el cursor. */
async function insertImages(view: EditorView, files: File[], isCurrent: () => boolean) {
  for (const file of files) {
    const path = await useAppStore.getState().saveImage(file);
    if (path === null) return;
    // Mientras se guardaba se ha podido abrir otra nota: el archivo queda en su carpeta.
    if (!isCurrent()) return;
    view.dispatch(view.state.replaceSelection(`![[${path}]]\n`), { userEvent: 'input.paste' });
  }
}

function imagesOf(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter(({ type }) => imageExtensionOf(type) !== null);
}

/** Primera línea visible en el modo lectura, desde 1. */
function topLineOf(reading: HTMLElement): number | null {
  const { top } = reading.getBoundingClientRect();
  for (const element of blocksOf(reading)) {
    if (element.getBoundingClientRect().bottom > top + 1) return Number(element.dataset['line']);
  }
  return null;
}

function showLine(reading: HTMLElement, line: number): void {
  let target: HTMLElement | undefined;
  for (const element of blocksOf(reading)) {
    if (Number(element.dataset['line']) > line) break;
    target = element;
  }
  if (line <= 1) reading.scrollTop = 0;
  else target?.scrollIntoView({ block: 'start' });
}

/** Bloques de primer nivel de la nota, no los de las notas incrustadas. */
function blocksOf(reading: HTMLElement): NodeListOf<HTMLElement> {
  return reading.querySelectorAll<HTMLElement>(':scope > .markdown > [data-line]');
}

export function Editor({
  text,
  revision,
  label,
  completionsLabel,
  path,
  mode,
  jump,
  onEdit,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const reading = useRef<HTMLDivElement>(null);
  /** Línea que se ve arriba: se conserva al cambiar de modo. */
  const topLine = useRef(1);
  const isReading = mode === 'reading';
  /** Lo que muestra el modo lectura. En los demás no se actualiza. */
  const [readingText, setReadingText] = useState(text);
  const latest = useRef({ text, label, completionsLabel, path, mode, onEdit });

  useEffect(() => {
    latest.current = { text, label, completionsLabel, path, mode, onEdit };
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
          markdown({ base: markdownLanguage, extensions: noteSyntax }),
          syntaxHighlighting(highlighting),
          autocompletion({ override: [linkCompletion], icons: false }),
          EditorState.phrases.of({ Completions: latest.current.completionsLabel }),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          theme,
          labelling.of(labelled(latest.current.label)),
          locating.of(notePath.of(latest.current.path)),
          previewing.of(latest.current.mode === 'live' ? livePreview : []),
          EditorView.domEventObservers({
            scroll: (_event, target) => {
              // Oculto en el modo lectura, el editor no tiene altura ni posición.
              if (target.scrollDOM.clientHeight === 0) return;
              const { from } = target.lineBlockAtHeight(target.scrollDOM.scrollTop);
              topLine.current = target.state.doc.lineAt(from).number;
            },
          }),
          EditorView.domEventHandlers({
            paste: (event, target) => {
              const images = imagesOf(event.clipboardData);
              // Al copiar de un documento llega texto y su captura: vale el texto.
              if (images.length === 0 || event.clipboardData?.getData('text/plain')) return false;
              event.preventDefault();
              void insertImages(target, images, () => view.current === target);
              return true;
            },
            drop: (event, target) => {
              const images = imagesOf(event.dataTransfer);
              if (images.length === 0) return false;
              event.preventDefault();
              const position = target.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position !== null) target.dispatch({ selection: { anchor: position } });
              target.focus();
              void insertImages(target, images, () => view.current === target);
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (latest.current.mode === 'reading') setReadingText(update.state.doc.toString());
            if (update.transactions.some((change) => change.annotation(fromDisk))) return;
            // El estado es inmutable: el texto se obtiene solo cuando toca guardar.
            const { state } = update;
            latest.current.onEdit(() => state.sliceDoc());
          }),
        ],
      }),
    );
    setReadingText(editor.state.doc.toString());
    syncFocus(editor);
  }, [revision]);

  useEffect(() => {
    view.current?.dispatch({ effects: locating.reconfigure(notePath.of(path)) });
  }, [path]);

  // Antes de pintar, para que no se vea la nota con el modo anterior ni en otra posición.
  useLayoutEffect(() => {
    const editor = view.current;
    if (editor === null) return;
    editor.dispatch({ effects: previewing.reconfigure(mode === 'live' ? livePreview : []) });
    syncFocus(editor);
    if (mode === 'reading') {
      setReadingText(editor.state.doc.toString());
    } else {
      const line = editor.state.doc.line(Math.min(topLine.current, editor.state.doc.lines));
      editor.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start' }) });
    }
    if (reading.current) showLine(reading.current, topLine.current);
  }, [mode]);

  useEffect(() => {
    const editor = view.current;
    if (editor === null || jump === null) return;
    const target = 'line' in jump ? jump : findSection(editor.state.doc.toString(), jump);
    if (target === null) return;
    const line = editor.state.doc.line(Math.min(target.line, editor.state.doc.lines));
    editor.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start' }),
    });
    if (reading.current) showLine(reading.current, line.number);
    topLine.current = line.number;
  }, [jump]);

  const focusRequested = useAppStore((state) => state.focusRequested);
  useEffect(() => {
    if (!focusRequested) return;
    if (reading.current) reading.current.focus({ preventScroll: true });
    else view.current?.focus();
    useAppStore.getState().noteFocused();
  }, [focusRequested]);

  const onToggleTask = useCallback((line: number) => {
    if (view.current) toggleTask(view.current, line);
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: labelling.reconfigure(labelled(label)) });
  }, [label]);

  return (
    <>
      <div className="editor" ref={host} hidden={isReading} />
      {isReading && (
        <div
          className="reading"
          ref={reading}
          tabIndex={0}
          role="article"
          aria-label={label}
          onScroll={({ currentTarget }) => {
            topLine.current = topLineOf(currentTarget) ?? topLine.current;
          }}
        >
          <MarkdownView text={readingText} path={path} onToggleTask={onToggleTask} />
        </div>
      )}
    </>
  );
}
