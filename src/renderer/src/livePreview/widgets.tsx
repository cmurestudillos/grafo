import { Facet } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { createRoot, type Root } from 'react-dom/client';
import { MarkdownView } from '../markdown/MarkdownView';
import { toggleTask } from './tasks';

/** Ruta de la nota abierta: de ella dependen los enlaces. */
export const notePath = Facet.define<string, string>({ combine: (values) => values[0] ?? '' });

interface Mounted {
  root: Root;
  observer: ResizeObserver;
  widget: MarkdownWidget;
}

const mounted = new WeakMap<HTMLElement, Mounted>();

/** Últimas alturas: la barra de desplazamiento salta menos al volver a pintar un bloque. */
const heights = new Map<string, number>();
const MAX_HEIGHTS = 500;

/** Trozo de la nota ya formateado. Un clic fuera de sus enlaces y botones muestra el texto. */
export class MarkdownWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly path: string,
    readonly isBlock: boolean,
  ) {
    super();
  }

  override eq(other: MarkdownWidget): boolean {
    return (
      other.source === this.source && other.path === this.path && other.isBlock === this.isBlock
    );
  }

  override get estimatedHeight(): number {
    return this.isBlock ? (heights.get(this.source) ?? -1) : -1;
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement(this.isBlock ? 'div' : 'span');
    dom.className = this.isBlock ? 'live-block' : 'live-inline';
    const observer = new ResizeObserver(() => {
      const current = mounted.get(dom);
      if (current?.widget.isBlock && dom.isConnected) {
        if (heights.size >= MAX_HEIGHTS) heights.clear();
        heights.set(current.widget.source, dom.offsetHeight);
      }
      view.requestMeasure();
    });
    observer.observe(dom);
    mounted.set(dom, { root: createRoot(dom), observer, widget: this });
    dom.addEventListener('mousedown', (event) => {
      const { target } = event;
      if (!(event instanceof MouseEvent) || event.button !== 0 || !(target instanceof Element))
        return;
      if (target.closest('a, button, input, summary')) return;
      event.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: view.posAtDOM(dom) } });
    });
    this.#render(dom, view);
    return dom;
  }

  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const current = mounted.get(dom);
    if (!current || current.widget.isBlock !== this.isBlock) return false;
    mounted.set(dom, { ...current, widget: this });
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
    mounted.get(dom)?.root.render(
      <MarkdownView
        text={this.source}
        path={this.path}
        onToggleTask={(line) => {
          const first = view.state.doc.lineAt(view.posAtDOM(dom)).number;
          toggleTask(view, first + line - 1);
        }}
      />,
    );
  }
}

export class TaskWidget extends WidgetType {
  constructor(readonly isChecked: boolean) {
    super();
  }

  override eq(other: TaskWidget): boolean {
    return other.isChecked === this.isChecked;
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'live-task';
    box.checked = this.isChecked;
    // Sin esto, el clic movería el cursor a la línea y mostraría la sintaxis.
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    box.addEventListener('click', (event) => {
      event.preventDefault();
      toggleTask(view, view.state.doc.lineAt(view.posAtDOM(box)).number);
    });
    return box;
  }
}

/** Marca de lista o línea horizontal. */
export class MarkWidget extends WidgetType {
  constructor(readonly kind: 'bullet' | 'rule') {
    super();
  }

  override eq(other: MarkWidget): boolean {
    return other.kind === this.kind;
  }

  override toDOM(): HTMLElement {
    const mark = document.createElement('span');
    mark.className = `live-${this.kind}`;
    if (this.kind === 'bullet') mark.textContent = '•';
    return mark;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}
