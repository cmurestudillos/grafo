/** Las propiedades en live preview: una tabla en lugar del YAML, que solo se ve en modo fuente. */
import { EditorState, StateField, Text, Transaction, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { createRoot, type Root } from 'react-dom/client';
import { readProperties } from '../../../shared/editProperties';
import { Properties } from '../Properties';
import { frontmatterEnd } from './frontmatter';
import { notePath } from './path';

interface Mounted {
  root: Root;
  observer: ResizeObserver;
}

const mounted = new WeakMap<HTMLElement, Mounted>();
const ROW_HEIGHT = 34;

class PropertiesWidget extends WidgetType {
  constructor(
    readonly head: string,
    readonly path: string,
  ) {
    super();
  }

  override eq(other: PropertiesWidget): boolean {
    return other.head === this.head && other.path === this.path;
  }

  override get estimatedHeight(): number {
    return ((readProperties(this.head)?.length ?? 0) + 1) * ROW_HEIGHT;
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div');
    dom.className = 'live-properties';
    const observer = new ResizeObserver(() => {
      view.requestMeasure();
    });
    observer.observe(dom);
    mounted.set(dom, { root: createRoot(dom), observer });
    this.#render(dom, view);
    return dom;
  }

  /** Sin crear otra tabla: el campo en el que se escribe no debe perder el foco. */
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    if (!mounted.has(dom)) return false;
    this.#render(dom, view);
    return true;
  }

  override destroy(dom: HTMLElement): void {
    const current = mounted.get(dom);
    if (!current) return;
    mounted.delete(dom);
    current.observer.disconnect();
    // React no deja desmontar una raíz mientras pinta otra.
    setTimeout(() => {
      current.root.unmount();
    });
  }

  #render(dom: HTMLElement, view: EditorView): void {
    mounted.get(dom)?.root.render(<Properties head={this.head} path={this.path} view={view} />);
  }
}

interface Shown {
  head: string;
  /** Final de lo que sustituye la tabla, o 0 si no hay: sin propiedades o con un YAML roto. */
  end: number;
  /** Si la nota acaba en las propiedades. */
  isLast: boolean;
  decorations: DecorationSet;
}

function show(state: EditorState, previous?: Shown): Shown {
  const end = frontmatterEnd(state);
  const head = state.doc.sliceString(0, end);
  if (end === 0 || readProperties(head) === null) {
    return { head: '', end: 0, isLast: false, decorations: Decoration.none };
  }
  const isLast = end === state.doc.length;
  if (previous?.head === head && previous.isLast === isLast) return previous;
  const widget = new PropertiesWidget(head, state.facet(notePath));
  if (!isLast) {
    const table = Decoration.replace({ widget, block: true }).range(0, end);
    return { head, end, isLast, decorations: Decoration.set(table) };
  }
  // La nota acaba aquí: el último `---` se oculta, pero deja su línea para poder escribir.
  const last = state.doc.lineAt(end);
  const decorations = Decoration.set([
    Decoration.replace({ widget, block: true }).range(0, last.from - 1),
    Decoration.replace({}).range(last.from, end),
  ]);
  return { head, end, isLast, decorations };
}

const shown = StateField.define<Shown>({
  create: (state) => show(state),
  update: (value, { state, startState, docChanged }) => {
    if (state.facet(notePath) !== startState.facet(notePath)) return show(state);
    return docChanged ? show(state, value) : value;
  },
  provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
});

/** Final de la tabla de propiedades, o 0 si no se muestra. */
export const propertiesEnd = (state: EditorState): number => state.field(shown, false)?.end ?? 0;

/** Primera posición en la que se puede escribir. */
const bodyStart = (state: EditorState): number => {
  const end = propertiesEnd(state);
  return end === 0 ? 0 : Math.min(end + 1, state.doc.length);
};

/** Lo que viene del teclado o del ratón, no de la tabla ni de otro panel. */
const isTyped = (transaction: Transaction): boolean =>
  ['input', 'delete', 'move'].some((event) => transaction.isUserEvent(event));

/** Si solo se escribe detrás de unas propiedades que acaban la nota. */
function isAppending({ startState, changes }: Transaction): boolean {
  const { length } = startState.doc;
  let appends = propertiesEnd(startState) === length;
  changes.iterChanges((from) => {
    appends &&= from === length;
  });
  return appends;
}

/** El YAML no se ve: escribir o borrar en el texto no debe romperlo. */
const protection: Extension = [
  EditorState.changeFilter.of((transaction) => {
    const start = bodyStart(transaction.startState);
    if (start === 0 || !isTyped(transaction) || isAppending(transaction)) return true;
    // El filtro por tramos deja pasar lo que se inserta justo en su borde.
    const inserted: number[] = [];
    transaction.changes.iterChanges((from, to) => {
      if (from === to) inserted.push(from);
    });
    return inserted.includes(0) ? false : [0, start];
  }),
  EditorState.transactionFilter.of((transaction) => {
    const { startState, changes, docChanged } = transaction;
    if (!docChanged || propertiesEnd(startState) === 0) return transaction;
    if (!isTyped(transaction) || !isAppending(transaction)) return transaction;
    // Falta la línea del texto: sin ella, lo escrito quedaría pegado a `---`.
    let inserted = Text.of(['', '']);
    changes.iterChanges((_fromA, _toA, _fromB, _toB, text) => {
      inserted = inserted.append(text);
    });
    const { length } = startState.doc;
    const userEvent = transaction.annotation(Transaction.userEvent);
    return {
      changes: { from: length, insert: inserted },
      selection: { anchor: length + inserted.length },
      scrollIntoView: true,
      ...(userEvent !== undefined && { userEvent }),
    };
  }),
  EditorView.domEventHandlers({
    // Sin esperar a la actualización siguiente: la primera tecla puede llegar antes.
    focus: (_event, view) => {
      leaveProperties(view, view.state);
    },
  }),
  EditorView.updateListener.of(({ view, state }) => {
    if (view.hasFocus) leaveProperties(view, state);
  }),
];

/** Saca el cursor de la parte que tapa la tabla. */
function leaveProperties(view: EditorView, state: EditorState): void {
  const start = bodyStart(state);
  const { ranges } = state.selection;
  if (ranges.every(({ from }) => from >= start)) return;
  const { anchor, head } = state.selection.main;
  view.dispatch({ selection: { anchor: Math.max(start, anchor), head: Math.max(start, head) } });
}

export const properties: Extension = [shown, protection];
