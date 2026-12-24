import { toJsxRuntime, type Components } from 'hast-util-to-jsx-runtime';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { messagesFor, type Messages } from '../../../shared/i18n';
import { imageTypeOf, parseImageSize } from '../../../shared/images';
import { decodeUrl, EXTERNAL_URL } from '../../../shared/parser';
import { splitSubpath } from '../../../shared/parser/linkText';
import { findSection } from '../../../shared/parser/section';
import { NOTE_EXTENSION, noteNameOf } from '../../../shared/paths';
import { onOpen } from '../openClicks';
import { useAppStore } from '../store';
import { CodeBlock, DiagramBlock, Formula } from './blocks';
import { Image, VaultImage } from './images';
import { useResolvedLink } from './links';
import { postProcess, usePluginStore } from '../plugins/runtime';
import { fromHtml, toHtml } from './postProcess';
import { LARGE_TEXT, LargeContent, renderAside } from './LargeContent';
import { renderMarkdown, type HastRoot } from './render';

/** Notas incrustadas unas dentro de otras. */
const MAX_EMBED_DEPTH = 5;

interface RenderContext {
  /** Nota en la que está escrito el texto: los enlaces dependen de ella. */
  path: string;
  messages: Messages;
  /** Fragmentos que ya se están mostrando por encima, para no incrustarlos sin fin. */
  ancestors: readonly string[];
  /** `line` se cuenta desde 1 dentro del texto pintado. */
  onToggleTask: ((line: number) => void) | null;
}

const Context = createContext<RenderContext | null>(null);

function useRenderContext(): RenderContext {
  const context = useContext(Context);
  if (context === null) throw new Error('Falta el contexto de MarkdownView');
  return context;
}

interface Props {
  text: string;
  path: string;
  onToggleTask?: (line: number) => void;
  /** Si pasa por los post-procesadores de los plugins. Solo la nota entera en modo lectura. */
  isProcessed?: boolean;
  /** Línea que debe verse cuanto antes, si la nota es enorme. */
  firstLine?: number;
  /** Una nota enorme avisa cada vez que se pinta otro tramo. */
  onGrow?: () => void;
}

export function MarkdownView({ text, path, onToggleTask, isProcessed, firstLine, onGrow }: Props) {
  const language = useAppStore((state) => state.settings?.language ?? 'es');
  return (
    <Markdown
      text={text}
      path={path}
      messages={messagesFor(language)}
      ancestors={[]}
      onToggleTask={onToggleTask ?? null}
      isProcessed={isProcessed ?? false}
      firstLine={firstLine ?? 1}
      onGrow={onGrow}
    />
  );
}

/** Nota entera, o una parte, dentro de un canvas. `subpath` empieza por `#` o está vacío. */
export function EmbeddedNote({ path, subpath }: { path: string; subpath: string }) {
  const language = useAppStore((state) => state.settings?.language ?? 'es');
  const { heading, block } = splitSubpath(subpath);
  const context = useMemo(
    () => ({ path, messages: messagesFor(language), ancestors: [], onToggleTask: null }),
    [path, language],
  );
  return (
    <Context.Provider value={context}>
      <NoteEmbed path={path} heading={heading} block={block} />
    </Context.Provider>
  );
}

function Markdown({
  text,
  path,
  messages,
  ancestors,
  onToggleTask,
  isProcessed = false,
  firstLine = 1,
  onGrow,
}: RenderContext & {
  text: string;
  isProcessed?: boolean;
  firstLine?: number;
  onGrow?: (() => void) | undefined;
}) {
  const isLarge = isProcessed && text.length > LARGE_TEXT;
  const tree = useTree(text, path, messages, isLarge);
  const processed = useProcessed(tree, path, isProcessed);
  const content = useMemo(
    () => (isLarge || processed === null ? null : toReact(processed)),
    [processed, isLarge],
  );
  const context = useMemo(
    () => ({ path, messages, ancestors, onToggleTask }),
    [path, messages, ancestors, onToggleTask],
  );
  return (
    <Context.Provider value={context}>
      {isLarge && processed ? (
        <LargeContent tree={processed} toReact={toReact} firstLine={firstLine} onGrow={onGrow} />
      ) : (
        <div className="markdown" aria-busy={isLarge}>
          {content}
        </div>
      )}
    </Context.Provider>
  );
}

/** Las notas enormes se interpretan aparte. Hasta que llegan, `null` o lo que ya se veía. */
function useTree(
  text: string,
  path: string,
  messages: Messages,
  isLarge: boolean,
): HastRoot | null {
  const small = useMemo(() => {
    const { footnotes, footnoteBack } = messages;
    return isLarge ? null : renderMarkdown(text, { footnotes, footnoteBack });
  }, [text, messages, isLarge]);
  const [large, setLarge] = useState<{ path: string; tree: HastRoot }>();
  useEffect(() => {
    if (!isLarge) return;
    let isCurrent = true;
    const { footnotes, footnoteBack } = messages;
    void renderAside(text, { footnotes, footnoteBack }).then((tree) => {
      if (isCurrent) setLarge({ path, tree });
    });
    return () => {
      isCurrent = false;
    };
  }, [text, path, messages, isLarge]);
  return small ?? (large?.path === path ? large.tree : null);
}

/** El árbol después de los plugins. Mientras contestan, o si fallan, el original. */
function useProcessed(tree: HastRoot | null, path: string, isNeeded: boolean): HastRoot | null {
  const processors = usePluginStore((state) => state.processors);
  const [result, setResult] = useState<{ source: HastRoot; tree: HastRoot }>();
  useEffect(() => {
    if (!isNeeded || processors === '' || tree === null) return;
    let isCurrent = true;
    const html = toHtml(tree);
    void postProcess(html, path).then((changed) => {
      if (isCurrent) setResult({ source: tree, tree: changed === html ? tree : fromHtml(changed) });
    });
    return () => {
      isCurrent = false;
    };
  }, [tree, path, isNeeded, processors]);
  return isNeeded && processors !== '' && result?.source === tree ? result.tree : tree;
}

/** Los atributos vienen de la nota: cualquiera puede faltar. */
interface ElementProps {
  children?: ReactNode;
  'data-line'?: string | number;
}

interface LinkProps extends ElementProps {
  'data-target'?: string;
  'data-heading'?: string;
  'data-block'?: string;
  'data-alias'?: string;
}

const textOf = (children: ReactNode): string =>
  Array.isArray(children)
    ? children.map(textOf).join('')
    : typeof children === 'string'
      ? children
      : '';

const components = {
  'grafo-paragraph': (props: ElementProps) => <div className="paragraph" {...props} />,
  a: Anchor,
  img: LinkedOrWebImage,
  input: TaskCheckbox,
  table: (props: ElementProps) => (
    <div className="table">
      <table {...props} />
    </div>
  ),
  'grafo-link': (props: LinkProps) => (
    <InternalLink
      kind="wikilink"
      target={props['data-target'] ?? ''}
      heading={props['data-heading'] ?? null}
      block={props['data-block'] ?? null}
    >
      {props.children}
    </InternalLink>
  ),
  'grafo-embed': Embed,
  'grafo-tag': ({ children }: ElementProps) => <span className="tag">{children}</span>,
  'grafo-math': ({ children, ...props }: ElementProps & { 'data-display'?: string }) => (
    <Formula tex={textOf(children)} isDisplay={props['data-display'] !== undefined} />
  ),
  'grafo-code': function Code({ children, ...props }: ElementProps & { 'data-lang'?: string }) {
    const { messages } = useRenderContext();
    const code = textOf(children);
    const language = props['data-lang'];
    const block =
      language?.toLowerCase() === 'mermaid' ? (
        <DiagramBlock code={code} messages={messages} />
      ) : (
        <CodeBlock code={code} language={language} messages={messages} />
      );
    return <div data-line={props['data-line']}>{block}</div>;
  },
  'grafo-callout'({
    children,
    ...props
  }: ElementProps & { 'data-type'?: string; 'data-fold'?: string }) {
    const fold = props['data-fold'];
    const attributes = {
      className: 'callout',
      'data-callout': props['data-type'],
      'data-line': props['data-line'],
    };
    return fold === undefined ? (
      <div {...attributes}>{children}</div>
    ) : (
      <details {...attributes} open={fold === 'open'}>
        {children}
      </details>
    );
  },
  'grafo-callout-title': ({ children, ...props }: ElementProps & { 'data-fold'?: string }) =>
    props['data-fold'] === undefined ? (
      <div className="callout-title">{children}</div>
    ) : (
      <summary className="callout-title">{children}</summary>
    ),
  'grafo-callout-body': ({ children }: ElementProps) => (
    <div className="callout-body">{children}</div>
  ),
};

function toReact(tree: HastRoot): ReactNode {
  return toJsxRuntime(tree, {
    Fragment,
    jsx,
    jsxs,
    ignoreInvalidStyle: true,
    // Los tipos solo admiten elementos de HTML, no los propios.
    components: components as unknown as Partial<Components>,
  }) as ReactNode;
}

function LinkedOrWebImage({ src, alt }: { src?: string; alt?: string }) {
  const { path, messages } = useRenderContext();
  return src ? <Image src={src} alt={alt ?? ''} source={path} messages={messages} /> : null;
}

function Anchor({ href, children, ...props }: ElementProps & { href?: string; id?: string }) {
  const { openWeb } = useAppStore.getState();
  if (href === undefined) return <a {...props}>{children}</a>;
  if (href.startsWith('#')) {
    const scroll = (event: MouseEvent<HTMLAnchorElement>): void => {
      event.preventDefault();
      // El saneado antepone el prefijo a los `id`, pero no a los enlaces.
      const id = CSS.escape(`user-content-${decodeUrl(href.slice(1))}`);
      const view = event.currentTarget.closest('.markdown');
      view?.querySelector(`#${id}`)?.scrollIntoView({ block: 'center' });
    };
    return (
      <a {...props} href={href} onClick={scroll}>
        {children}
      </a>
    );
  }
  if (EXTERNAL_URL.test(href)) {
    return (
      <a
        {...props}
        href={href}
        title={href}
        draggable={false}
        onClick={(event) => {
          event.preventDefault();
          void openWeb(href);
        }}
      >
        {children}
      </a>
    );
  }
  return (
    <InternalLink kind="markdown" {...splitSubpath(decodeUrl(href))}>
      {children}
    </InternalLink>
  );
}

function InternalLink({
  kind,
  target,
  heading,
  block,
  children,
}: {
  kind: 'wikilink' | 'markdown';
  target: string;
  heading: string | null;
  block: string | null;
  children: ReactNode;
}) {
  const { path } = useRenderContext();
  const { followLink } = useAppStore.getState();
  const isBroken = useResolvedLink(path, { kind, target }) === null;
  return (
    <a
      href="#"
      className={isBroken ? 'internal broken' : 'internal'}
      draggable={false}
      {...onOpen((inNewTab) => followLink(path, { kind, target, heading, block }, inNewTab))}
    >
      {children}
    </a>
  );
}

function TaskCheckbox({ checked, ...props }: ElementProps & { checked?: boolean }) {
  const { onToggleTask, messages } = useRenderContext();
  const line = Number(props['data-line']);
  const canToggle = onToggleTask !== null && Number.isInteger(line);
  return (
    <input
      type="checkbox"
      checked={checked ?? false}
      disabled={!canToggle}
      aria-label={messages.task}
      onChange={() => {
        if (canToggle) onToggleTask(line);
      }}
    />
  );
}

function Embed(props: LinkProps) {
  const { path: source, messages } = useRenderContext();
  const target = props['data-target'] ?? '';
  const heading = props['data-heading'] ?? null;
  const block = props['data-block'] ?? null;
  const alias = props['data-alias'] ?? null;
  const path = useResolvedLink(source, { kind: 'wikilink', target });

  if (path === undefined) return null;
  if (path === null) return <span className="missing">{messages.brokenLink(target)}</span>;
  if (NOTE_EXTENSION.test(path)) {
    return <NoteEmbed path={path} heading={heading} block={block} />;
  }
  if (imageTypeOf(path) !== null) {
    const size = parseImageSize(alias);
    const alt = size || alias === null ? target : alias;
    return <VaultImage path={path} alt={alt} size={size} messages={messages} />;
  }
  return (
    <InternalLink kind="wikilink" target={target} heading={null} block={null}>
      {alias ?? target}
    </InternalLink>
  );
}

function NoteEmbed({
  path,
  heading,
  block,
}: {
  path: string;
  heading: string | null;
  block: string | null;
}) {
  const { messages, ancestors } = useRenderContext();
  const { followLink } = useAppStore.getState();
  const text = useNoteText(path);
  const id = JSON.stringify([path, heading, block]);
  const section = useMemo(
    () => (typeof text === 'string' ? findSection(text, { heading, block }) : null),
    [text, heading, block],
  );
  const below = useMemo(() => [...ancestors, id], [ancestors, id]);
  const name = noteNameOf(path);

  let content: ReactNode = null;
  if (ancestors.includes(id) || ancestors.length >= MAX_EMBED_DEPTH) {
    content = <p className="missing">{messages.embedTooDeep}</p>;
  } else if (section) {
    content = (
      <Markdown
        text={section.text}
        path={path}
        messages={messages}
        ancestors={below}
        // Las tareas de otra nota se marcan en ella.
        onToggleTask={null}
      />
    );
  } else if (text !== undefined) {
    const problem = text === null ? messages.brokenLink(name) : messages.missingSection(name);
    content = <p className="missing">{problem}</p>;
  }
  return (
    <div className="embed">
      <a
        href="#"
        className="embed-title"
        draggable={false}
        onClick={(event) => {
          event.preventDefault();
          void followLink(path, { kind: 'wikilink', target: `/${path}`, heading, block });
        }}
      >
        {[name, ...(heading?.split('#') ?? [])].join(' › ')}
      </a>
      {content}
    </div>
  );
}

/** Texto de otra nota, al día con el disco. `null` si no se puede leer. */
function useNoteText(path: string): string | null | undefined {
  const indexStatus = useAppStore((state) => state.indexStatus);
  const revision = indexStatus?.state === 'ready' ? indexStatus : null;
  const [note, setNote] = useState<{ path: string; text: string | null }>();

  useEffect(() => {
    let isCurrent = true;
    void window.grafo.invoke('note:read', path).then((reply) => {
      if (!isCurrent) return;
      const text = reply.ok ? reply.value.text : null;
      setNote((previous) =>
        previous?.path === path && previous.text === text ? previous : { path, text },
      );
    });
    return () => {
      isCurrent = false;
    };
  }, [path, revision]);

  return note?.path === path ? note.text : undefined;
}
