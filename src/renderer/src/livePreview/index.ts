/** Modo live preview: la sintaxis solo se ve donde está el cursor. */
import { syntaxTree } from '@codemirror/language';
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { EXTERNAL_URL, decodeUrl } from '../../../shared/parser';
import { parseLinkText, splitSubpath } from '../../../shared/parser/linkText';
import type { LinkTarget } from '../../../shared/links';
import { LinkWatcher } from '../markdown/links';
import { wantsNewTab } from '../commands';
import { useAppStore, type Subpath } from '../store';
import { MarkdownWidget, MarkWidget, notePath, TaskWidget } from './widgets';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

const setFocused = StateEffect.define<boolean>();
/** El índice ha contestado: puede haber enlaces rotos o que ya no lo están. */
const linksChecked = StateEffect.define();

/** Sin el foco en la nota no hay cursor, así que no se muestra ninguna sintaxis. */
const focused = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) =>
    transaction.effects.reduce(
      (current, effect) => (effect.is(setFocused) ? effect.value : current),
      value,
    ),
});

function isTouched(state: EditorState, from: number, to: number): boolean {
  return (
    state.field(focused) &&
    state.selection.ranges.some((range) => range.from <= to && range.to >= from)
  );
}

export interface PreviewBlock {
  from: number;
  to: number;
}

/** Bloques que se pintan enteros. Solo los de primer nivel: los demás van dentro de uno de ellos. */
export function findBlocks(state: EditorState): PreviewBlock[] {
  const blocks: PreviewBlock[] = [];
  const frontmatter = frontmatterEnd(state);
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.from < frontmatter || !isRendered(state, node)) continue;
    blocks.push({ from: state.doc.lineAt(node.from).from, to: state.doc.lineAt(node.to).to });
  }
  return blocks;
}

function isRendered(state: EditorState, node: SyntaxNode): boolean {
  switch (node.name) {
    case 'FencedCode':
    case 'Table':
    case 'BlockMath':
    case 'HTMLBlock':
      return true;
    case 'Blockquote':
      return /^>\s*\[![^\]]+\]/.test(state.doc.lineAt(node.from).text.trimStart());
    default:
      return false;
  }
}

/** Final del frontmatter, o 0 si no hay. */
export function frontmatterEnd({ doc }: EditorState): number {
  if (!/^\ufeff?---\s*$/.test(doc.line(1).text)) return 0;
  // Un frontmatter más largo no es realista, y así no se recorre toda la nota.
  const last = Math.min(doc.lines, 2_000);
  for (let number = 2; number <= last; number++) {
    const line = doc.line(number);
    if (/^---\s*$/.test(line.text)) return line.to;
  }
  return 0;
}

interface Blocks {
  all: PreviewBlock[];
  decorations: DecorationSet;
}

function decorateBlocks(state: EditorState, all: PreviewBlock[]): Blocks {
  const path = state.facet(notePath);
  const ranges = all
    .filter(({ from, to }) => !isTouched(state, from, to))
    .map(({ from, to }) =>
      Decoration.replace({
        widget: new MarkdownWidget(state.doc.sliceString(from, to), path, true),
        block: true,
      }).range(from, to),
    );
  return { all, decorations: Decoration.set(ranges) };
}

/** Los bloques cambian la altura de la nota: CodeMirror exige que salgan del estado. */
const blocks = StateField.define<Blocks>({
  create: (state) => decorateBlocks(state, findBlocks(state)),
  update(value, { state, startState, docChanged, selection }) {
    // Al activar el modo, el estado anterior todavía no tiene `focused`.
    const isParsed = docChanged || syntaxTree(state) !== syntaxTree(startState);
    if (isParsed) return decorateBlocks(state, findBlocks(state));
    const isMoved =
      selection !== undefined ||
      state.field(focused) !== startState.field(focused, false) ||
      state.facet(notePath) !== startState.facet(notePath);
    return isMoved ? decorateBlocks(state, value.all) : value;
  },
  provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
});

const hidden = Decoration.replace({});
const lineClass = (name: string): Decoration => Decoration.line({ class: name });

/** Decora lo que se ve. Exportada para los tests. */
export function decorateInline(
  state: EditorState,
  visible: readonly { from: number; to: number }[],
  isBroken: (link: LinkTarget) => boolean = () => false,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  const { doc } = state;
  const path = state.facet(notePath);
  const rendered = state.field(blocks).all.filter(({ from, to }) => !isTouched(state, from, to));
  const frontmatter = frontmatterEnd(state);

  const hide = (from: number, to: number): void => {
    if (from < to) ranges.push(hidden.range(from, to));
  };
  /** Oculta una marca y los espacios que la separan del texto. */
  const hideWithSpace = (from: number, to: number): void => {
    const space = /^[ \t]*/.exec(doc.sliceString(to, doc.lineAt(to).to))?.[0].length ?? 0;
    hide(from, to + space);
  };
  const hideMarks = (node: SyntaxNode, name: string): void => {
    for (const mark of node.getChildren(name)) hide(mark.from, mark.to);
  };
  const styleLines = (from: number, to: number, name: string): void => {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos);
      ranges.push(lineClass(name).range(line.from));
      pos = line.to + 1;
    }
  };
  const render = (from: number, to: number): void => {
    const widget = new MarkdownWidget(doc.sliceString(from, to), path, false);
    ranges.push(Decoration.replace({ widget }).range(from, to));
  };
  const link = (from: number, to: number, target: string): void => {
    if (from >= to) return;
    const attributes = { 'data-live-link': target };
    const internal = internalLinkOf(target);
    const name = internal && isBroken(internal) ? 'live-link broken' : 'live-link';
    ranges.push(Decoration.mark({ class: name, attributes }).range(from, to));
  };

  /** Devuelve `false` si no hay que mirar dentro. */
  const visit = (node: SyntaxNode): boolean => {
    const { from, to, name } = node;
    if (name !== 'Document' && from < frontmatter) return false;
    if (rendered.some((block) => from >= block.from && to <= block.to)) return false;
    const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
    if (heading !== undefined) {
      const line = doc.lineAt(from);
      ranges.push(lineClass(`live-heading live-h${heading}`).range(line.from));
      if (name.startsWith('ATX') && !isTouched(state, line.from, line.to)) {
        const [open, close] = node.getChildren('HeaderMark');
        if (open) hideWithSpace(open.from, open.to);
        if (close) hide(close.from, close.to);
      }
      return true;
    }
    switch (name) {
      case 'Emphasis':
      case 'StrongEmphasis':
        if (!isTouched(state, from, to)) hideMarks(node, 'EmphasisMark');
        return true;
      case 'Strikethrough':
        if (!isTouched(state, from, to)) hideMarks(node, 'StrikethroughMark');
        return true;
      case 'InlineCode':
        ranges.push(Decoration.mark({ class: 'live-code' }).range(from, to));
        if (!isTouched(state, from, to)) hideMarks(node, 'CodeMark');
        return false;
      case 'Escape':
        if (!isTouched(state, from, to)) hide(from, from + 1);
        return false;
      case 'HashTag':
        ranges.push(Decoration.mark({ class: 'tag' }).range(from, to));
        return false;
      case 'InlineMath':
      case 'Image':
        if (!isTouched(state, from, to) && doc.lineAt(from).to >= to) render(from, to);
        return false;
      case 'Wikilink': {
        const text = doc.sliceString(from, to);
        if (isTouched(state, from, to)) return false;
        if (text.startsWith('!')) {
          render(from, to);
          return false;
        }
        const { target, heading: section, block } = parseLinkText(text.slice(2, -2));
        if (target === '' && section === null && block === null) return false;
        const pipe = text.indexOf('|');
        const hasAlias = pipe !== -1 && text.slice(pipe + 1, -2).trim() !== '';
        const start = from + (hasAlias ? pipe + 1 : 2);
        const end = hasAlias || pipe === -1 ? to - 2 : from + pipe;
        hide(from, start);
        link(start, end, text);
        hide(end, to);
        return false;
      }
      case 'Link': {
        const url = node.getChild('URL');
        const [open, close] = node.getChildren('LinkMark');
        // Sin dirección, `[texto]` es texto normal o un enlace por referencia.
        if (!url || !open || !close || isTouched(state, from, to)) return true;
        hide(open.from, open.to);
        link(open.to, close.from, doc.sliceString(url.from, url.to));
        hide(close.from, to);
        return true;
      }
      case 'Autolink':
      case 'URL': {
        const isAlone = name === 'Autolink' || node.parent?.name !== 'Link';
        if (!isAlone || isTouched(state, from, to)) return false;
        const text = doc.sliceString(from, to).replace(/^<|>$/g, '');
        const url = EXTERNAL_URL.test(text)
          ? text
          : text.includes('@')
            ? `mailto:${text}`
            : `https://${text}`;
        link(from, to, url);
        return false;
      }
      case 'HorizontalRule':
        if (!isTouched(state, from, to)) {
          ranges.push(Decoration.replace({ widget: new MarkWidget('rule') }).range(from, to));
        }
        return false;
      case 'Blockquote':
        if (node.parent?.name !== 'Blockquote') styleLines(from, to, 'live-quote');
        return true;
      case 'QuoteMark': {
        const line = doc.lineAt(from);
        if (!isTouched(state, line.from, line.to)) hideWithSpace(from, to);
        return false;
      }
      case 'ListMark': {
        const line = doc.lineAt(from);
        if (isTouched(state, line.from, line.to)) return false;
        if (node.nextSibling?.name === 'Task') hideWithSpace(from, to);
        else if (/^[-*+]$/.test(doc.sliceString(from, to))) {
          ranges.push(Decoration.replace({ widget: new MarkWidget('bullet') }).range(from, to));
        }
        return false;
      }
      case 'TaskMarker': {
        const line = doc.lineAt(from);
        if (isTouched(state, line.from, line.to)) return false;
        const widget = new TaskWidget(/x/i.test(doc.sliceString(from, to)));
        ranges.push(Decoration.replace({ widget }).range(from, to));
        return false;
      }
      case 'FencedCode':
      case 'CodeBlock':
        styleLines(from, to, 'live-source');
        return false;
      default:
        return true;
    }
  };

  let previous = -1;
  for (const { from, to } of visible) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        // Un nodo que ocupa dos tramos visibles ya está decorado.
        if (ref.name !== 'Document' && ref.from < from && ref.from <= previous) {
          return ref.to > previous;
        }
        return visit(ref.node);
      },
    });
    previous = to;
  }
  if (frontmatter > 0) styleLines(0, frontmatter, 'live-frontmatter');
  return ranges;
}

const inline = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    readonly #links: LinkWatcher;

    constructor(view: EditorView) {
      this.#links = new LinkWatcher(() => {
        view.dispatch({ effects: linksChecked.of(null) });
      });
      this.decorations = this.#build(view);
    }

    update({
      view,
      state,
      startState,
      docChanged,
      viewportChanged,
      selectionSet,
      transactions,
    }: ViewUpdate): void {
      if (
        docChanged ||
        viewportChanged ||
        selectionSet ||
        transactions.some(({ effects }) => effects.some((effect) => effect.is(linksChecked))) ||
        syntaxTree(state) !== syntaxTree(startState) ||
        state.field(focused) !== startState.field(focused, false) ||
        state.facet(notePath) !== startState.facet(notePath)
      ) {
        this.decorations = this.#build(view);
      }
    }

    #build({ state, visibleRanges }: EditorView): DecorationSet {
      const path = state.facet(notePath);
      const isBroken = (link: LinkTarget): boolean => this.#links.isBroken(path, link);
      return Decoration.set(decorateInline(state, visibleRanges, isBroken), true);
    }

    destroy(): void {
      this.#links.destroy();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Abre un enlace ya formateado. Los que muestran su sintaxis se están editando. */
const linkClicks = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button > 1 || !(event.target instanceof Element)) return false;
    const target = event.target.closest('[data-live-link]')?.getAttribute('data-live-link');
    if (target === null || target === undefined) return false;
    event.preventDefault();
    openTarget(view.state.facet(notePath), target, wantsNewTab(event));
    return true;
  },
});

function openTarget(path: string, target: string, inNewTab: boolean): void {
  const { followLink, openWeb } = useAppStore.getState();
  const link = internalLinkOf(target);
  if (link) void followLink(path, link, inNewTab);
  else void openWeb(target.replace(/^<|>$/g, ''));
}

/** `null` si lleva fuera de la bóveda. */
function internalLinkOf(written: string): (LinkTarget & Subpath) | null {
  if (written.startsWith('[[')) {
    return { kind: 'wikilink', ...parseLinkText(written.slice(2, -2)) };
  }
  const url = written.replace(/^<|>$/g, '');
  if (EXTERNAL_URL.test(url)) return null;
  return { kind: 'markdown', ...splitSubpath(decodeUrl(url)) };
}

/** Al moverse con las flechas, entra en los bloques formateados en vez de saltarlos. */
function enterBlock(view: EditorView, isForward: boolean): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return false;
  const next = view.moveVertically(main, isForward).head;
  const skipped = state
    .field(blocks)
    .all.filter(({ from, to }) =>
      isForward ? from > main.head && from <= next : to < main.head && to >= next,
    );
  const block = isForward ? skipped[0] : skipped.at(-1);
  if (!block) return false;
  const anchor = isForward ? block.from : state.doc.lineAt(block.to).from;
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: 'select' });
  return true;
}

export const livePreview: Extension = [
  focused,
  EditorView.focusChangeEffect.of((_state, isFocused) => setFocused.of(isFocused)),
  blocks,
  inline,
  linkClicks,
  Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: (view) => enterBlock(view, true) },
      { key: 'ArrowUp', run: (view) => enterBlock(view, false) },
    ]),
  ),
  EditorView.editorAttributes.of({ class: 'live-preview' }),
];

/** Hay que llamarla al activar el modo con la nota ya enfocada: no habrá aviso del foco. */
export function syncFocus(view: EditorView): void {
  if (view.state.field(focused, false) !== undefined) {
    view.dispatch({ effects: setFocused.of(view.hasFocus) });
  }
}
