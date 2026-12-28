import { autocompletion } from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Annotation, Compartment, EditorState, Text, Transaction } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightSpecialChars,
  keymap,
  type ViewUpdate,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { imageExtensionOf } from '../../shared/images';
import { locateFrontmatter, mergeProperties, readProperties } from '../../shared/editProperties';
import { findSection } from '../../shared/parser/section';
import type { EditorMode } from '../../shared/types';
import { linkCompletion } from './linkCompletion';
import { livePreview, syncFocus } from './livePreview';
import { frontmatterEnd } from './livePreview/frontmatter';
import { noteSyntax } from './livePreview/syntax';
import { toggleTask } from './livePreview/tasks';
import { notePath } from './livePreview/path';
import { MarkdownView } from './markdown/MarkdownView';
import { Properties } from './Properties';
import { applyChange, createProperty, headOf } from './propertyEdits';
import { lineSavers, useAppStore, type Jump } from './store';

interface Props {
  /** Entrada del historial de la pestaña. */
  entry: string;
  /** Primera línea que se ve al abrir, desde 1. */
  line: number;
  /** Contenido cargado del disco. Solo se aplica al cambiar `revision`. */
  text: string;
  revision: number;
  label: string;
  completionsLabel: string;
  path: string;
  mode: EditorMode;
  /** Parte de la nota que hay que mostrar. */
  jump: Jump | null;
  /** Si está en el panel activo. */
  isFocused: boolean;
}

/** Marca lo que no ha escrito el usuario en este editor: recargas y cambios de otro panel. */
const external = Annotation.define<boolean>();

const LINE_DELAY_MS = 300;
const MAX_PARKED = 20;

interface OpenEditor {
  view: EditorView;
  pathOf: () => string;
}

/** Editores a la vista. Los que muestran la misma nota se mantienen iguales. */
const editors = new Set<OpenEditor>();

/** Cursor e historial de deshacer de los editores que se han dejado de ver, por su entrada. */
const parked = new Map<string, { doc: string }>();

function park(entry: string, state: EditorState): void {
  parked.delete(entry);
  parked.set(entry, state.toJSON({ history: historyField }) as { doc: string });
  const [oldest] = parked.keys();
  if (parked.size > MAX_PARKED && oldest !== undefined) parked.delete(oldest);
}

/** Lleva lo escrito en un editor a los demás de la misma nota. */
function mirror({ view, startState, state, changes }: ViewUpdate, path: string): void {
  for (const { view: other, pathOf } of editors) {
    if (other === view || pathOf() !== path) continue;
    const isSame = other.state.doc.length === startState.doc.length;
    other.dispatch({
      changes: isSame ? changes : { from: 0, to: other.state.doc.length, insert: state.doc },
      // Deshacer en un panel solo deshace lo que se ha escrito en él.
      annotations: [external.of(true), Transaction.addToHistory.of(false)],
    });
  }
}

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

/** Inserta una plantilla en el cursor. Sus propiedades van con las de la nota, si le faltan. */
function insertTemplate(view: EditorView, template: string): void {
  const place = locateFrontmatter(template);
  const body = place ? template.slice(place.close).replace(/^\r?\n/, '') : template;
  const merged = place === null || applyChange(view, mergeProperties(headOf(view), template));
  if (!merged) useAppStore.getState().reportSkippedProperties();
  const { doc, selection } = view.state;
  const start = frontmatterEnd(view.state);
  // Dentro del frontmatter, el texto lo rompería.
  const isInside = start > 0 && selection.main.from <= start;
  const needsLine = isInside && start === doc.length;
  const from = isInside ? Math.min(start + 1, doc.length) : selection.main.from;
  const to = Math.max(from, selection.main.to);
  const insert = Text.of(`${needsLine ? '\n' : ''}${body}`.split(/\r?\n/));
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
  });
  view.focus();
}

function imagesOf(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter(({ type }) => imageExtensionOf(type) !== null);
}

/** Primera línea visible en el modo lectura, desde 1. */
function topLineOf(reading: HTMLElement): number | null {
  const { top } = reading.getBoundingClientRect();
  const blocks = blocksOf(reading);
  // Van en orden: por bisección, una nota con miles de bloques se desplaza igual de bien.
  let start = 0;
  let end = blocks.length;
  while (start < end) {
    const middle = (start + end) >> 1;
    if ((blocks[middle]?.getBoundingClientRect().bottom ?? 0) > top + 1) end = middle;
    else start = middle + 1;
  }
  const line = blocks[start]?.dataset['line'];
  return line === undefined ? null : Number(line);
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

/** Si una nota enorme se está pintando y aún no ha llegado a esa línea. */
function isMissing(reading: HTMLElement, line: number): boolean {
  if (reading.querySelector(':scope > .markdown[aria-busy=true]') === null) return false;
  const last = [...blocksOf(reading)].at(-1);
  return last === undefined || Number(last.dataset['line']) <= line;
}

/** Bloques de primer nivel de la nota, no los de las notas incrustadas. */
function blocksOf(reading: HTMLElement): NodeListOf<HTMLElement> {
  return reading.querySelectorAll<HTMLElement>(':scope > .markdown > [data-line]');
}

export function Editor({
  entry,
  line: firstLine,
  text,
  revision,
  label,
  completionsLabel,
  path,
  mode,
  jump,
  isFocused,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const reading = useRef<HTMLDivElement>(null);
  /** Línea que se ve arriba: se conserva al cambiar de modo. */
  const topLine = useRef(firstLine);
  /** Línea a la que hay que ir en cuanto se pinte. */
  const pendingLine = useRef<number | null>(null);
  const lineTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Si el editor ya tiene contenido. */
  const isLoaded = useRef(false);
  const isReading = mode === 'reading';
  /** Lo que muestra el modo lectura. En los demás no se actualiza. */
  const [readingText, setReadingText] = useState(() => useAppStore.getState().textOf(path));
  const latest = useRef({ entry, text, label, completionsLabel, path, mode });

  useEffect(() => {
    latest.current = { entry, text, label, completionsLabel, path, mode };
  });

  const saveLine = useCallback(() => {
    clearTimeout(lineTimer.current);
    useAppStore.getState().rememberLine(latest.current.entry, topLine.current);
  }, []);
  /** Mientras se desplaza la nota no hace falta anotar cada línea. */
  const scrolledTo = useCallback(
    (line: number) => {
      topLine.current = line;
      clearTimeout(lineTimer.current);
      lineTimer.current = setTimeout(saveLine, LINE_DELAY_MS);
    },
    [saveLine],
  );

  const goToLine = useCallback((line: number) => {
    if (reading.current === null) return;
    // Antes de desplazarse: ver `data-jumped` en `styles.css`.
    reading.current.toggleAttribute('data-jumped', line > 1);
    showLine(reading.current, line);
    pendingLine.current = line > 1 && isMissing(reading.current, line) ? line : null;
  }, []);
  const onGrow = useCallback(() => {
    if (pendingLine.current !== null) goToLine(pendingLine.current);
  }, [goToLine]);
  const forgetPending = (): void => {
    pendingLine.current = null;
  };

  useEffect(() => {
    if (host.current === null) return;
    const editor = new EditorView({ parent: host.current });
    const opened: OpenEditor = { view: editor, pathOf: () => latest.current.path };
    view.current = editor;
    editors.add(opened);
    lineSavers.add(saveLine);
    return () => {
      park(latest.current.entry, editor.state);
      saveLine();
      editors.delete(opened);
      lineSavers.delete(saveLine);
      view.current = null;
      isLoaded.current = false;
      editor.destroy();
    };
  }, [saveLine]);

  useEffect(() => {
    const editor = view.current;
    if (editor === null) return;
    const content = useAppStore.getState().textOf(latest.current.path);
    // Siempre la del archivo: todos los editores de la nota deben contar igual las posiciones.
    const separator = lineSeparatorOf(latest.current.text);

    if (isLoaded.current && editor.state.lineBreak === separator) {
      // Como un cambio más, para poder deshacer la recarga y conservar la posición.
      const { anchor } = editor.state.selection.main;
      const insert = editor.state.toText(content);
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert },
        selection: { anchor: Math.min(anchor, insert.length) },
        annotations: external.of(true),
      });
      return;
    }

    const config = {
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
            scrolledTo(target.state.doc.lineAt(from).number);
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
          if (update.transactions.some((change) => change.annotation(external))) return;
          // El estado es inmutable: el texto se obtiene solo cuando toca guardar.
          const { state } = update;
          const { path: edited } = latest.current;
          useAppStore.getState().editNote(edited, () => state.sliceDoc());
          mirror(update, edited);
        }),
      ],
    };
    const previous = parked.get(latest.current.entry);
    editor.setState(
      // Si la nota ha cambiado mientras no se veía, lo guardado ya no vale.
      previous?.doc === content
        ? EditorState.fromJSON(previous, config, { history: historyField })
        : EditorState.create({ ...config, doc: content }),
    );
    isLoaded.current = true;
    setReadingText(editor.state.doc.toString());
    syncFocus(editor);
    if (topLine.current > 1) {
      const line = editor.state.doc.line(Math.min(topLine.current, editor.state.doc.lines));
      editor.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start' }) });
      goToLine(line.number);
    }
  }, [revision, scrolledTo, goToLine]);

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
    goToLine(topLine.current);
  }, [mode, goToLine]);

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
    goToLine(line.number);
    scrolledTo(line.number);
    useAppStore.getState().jumped();
  }, [jump, scrolledTo, goToLine]);

  const focusRequested = useAppStore((state) => state.focusRequested);
  useEffect(() => {
    if (!focusRequested || !isFocused) return;
    if (reading.current) reading.current.focus({ preventScroll: true });
    else view.current?.focus();
    useAppStore.getState().noteFocused();
  }, [focusRequested, isFocused]);

  const request = useAppStore((state) => state.editorRequest);
  useEffect(() => {
    const editor = view.current;
    if (request === null || !isFocused || editor === null) return;
    useAppStore.getState().editorRequestDone();
    if (request.kind === 'template') insertTemplate(editor, request.text);
    else createProperty(editor, request.name, latest.current.mode !== 'source');
  }, [request, isFocused]);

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
          // Si el usuario se mueve antes de que llegue la línea pendiente, manda él.
          onWheel={forgetPending}
          onPointerDown={forgetPending}
          onKeyDown={forgetPending}
          onScroll={({ currentTarget }) => {
            if (pendingLine.current !== null) return;
            scrolledTo(topLineOf(currentTarget) ?? topLine.current);
          }}
        >
          {view.current && <ReadingHead text={readingText} path={path} view={view.current} />}
          <MarkdownView
            text={readingText}
            path={path}
            onToggleTask={onToggleTask}
            isProcessed
            firstLine={topLine.current}
            onGrow={onGrow}
          />
        </div>
      )}
    </>
  );
}

/** Propiedades en el modo lectura. Si el YAML está roto, se ve como está escrito. */
function ReadingHead({ text, path, view }: { text: string; path: string; view: EditorView }) {
  const place = locateFrontmatter(text);
  if (place === null) return null;
  const head = text.slice(0, place.close);
  if (readProperties(head) === null) {
    return <pre className="broken-properties">{text.slice(place.start, place.end)}</pre>;
  }
  return <Properties head={head} path={path} view={view} />;
}
