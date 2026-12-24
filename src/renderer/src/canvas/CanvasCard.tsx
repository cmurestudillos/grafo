import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { SIDES, type CanvasNode } from '../../../shared/canvas';
import type { Messages } from '../../../shared/i18n';
import { imageTypeOf } from '../../../shared/images';
import { baseNameOf, DOCUMENT_EXTENSION, NOTE_EXTENSION, noteNameOf } from '../../../shared/paths';
import { OpenIcon } from '../icons';
import { VaultImage } from '../markdown/images';
import { EmbeddedNote, MarkdownView } from '../markdown/MarkdownView';
import { onOpen } from '../openClicks';
import { useAppStore } from '../store';
import { CORNERS, type Rect } from './geometry';

const PRESETS = new Set(['1', '2', '3', '4', '5', '6']);
const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

/** Variable con el color del elemento. Un color que no se entiende no se aplica. */
export function tintOf(color: string | null): CSSProperties {
  if (color === null) return {};
  const value = PRESETS.has(color) ? `var(--canvas-${color})` : HEX.test(color) ? color : null;
  return value === null ? {} : ({ '--tint': value } as CSSProperties);
}

export const isWebUrl = (url: string): boolean =>
  URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

export function titleOf(node: CanvasNode, { canvas }: Messages): string {
  switch (node.type) {
    case 'text':
      return node.text.trim().split('\n', 1)[0]?.slice(0, 80) || canvas.emptyCard;
    case 'file':
      return nameOfFile(node.file) + node.subpath;
    case 'link':
      return isWebUrl(node.url) ? new URL(node.url).hostname : node.url || canvas.emptyCard;
    case 'group':
      return node.label || canvas.group;
    case 'unknown':
      return canvas.unknown;
  }
}

const nameOfFile = (path: string): string =>
  NOTE_EXTENSION.test(path) ? noteNameOf(path) : baseNameOf(path);

interface Props {
  node: CanvasNode;
  rect: Rect;
  /** Ruta del canvas: los enlaces de los textos dependen de ella. */
  path: string;
  isSelected: boolean;
  isEditing: boolean;
  /** Está tan lejos que solo se leería el título. */
  isDistant: boolean;
  /** Destino de la conexión que se está dibujando. */
  isTarget: boolean;
  onEdit: (id: string, field: string, value: string) => void;
  onEditEnd: () => void;
  messages: Messages;
}

/** Los gestos los atiende el canvas, que reconoce la tarjeta por `data-node`. */
export const CanvasCard = memo(function CanvasCard({
  node,
  rect,
  path,
  isSelected,
  isEditing,
  isDistant,
  isTarget,
  onEdit,
  onEditEnd,
  messages,
}: Props) {
  const { id, type } = node;
  const classes = ['canvas-card', type];
  if (isSelected) classes.push('selected');
  if (isTarget) classes.push('target');
  const title = titleOf(node, messages);

  let content: ReactNode;
  if (isEditing && type !== 'file' && type !== 'unknown') {
    content = <CardField {...{ node, onEdit, onEditEnd, messages }} />;
  } else if (type === 'group') {
    content = <span className="group-label">{node.label}</span>;
  } else if (isDistant) {
    content = <strong className="card-title">{title}</strong>;
  } else {
    content = (
      <div className="card-content">
        <CardContent node={node} path={path} title={title} messages={messages} />
      </div>
    );
  }

  return (
    <div
      className={classes.join(' ')}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        ...tintOf(node.color),
      }}
      role="group"
      aria-label={title}
      aria-current={isSelected ? 'true' : undefined}
      tabIndex={0}
      data-node={id}
    >
      {content}
      {isSelected &&
        CORNERS.map((corner) => (
          <span key={corner} className={`corner ${corner}`} data-corner={corner} />
        ))}
      {SIDES.map((side) => (
        <span key={side} className={`port ${side}`} data-side={side} />
      ))}
    </div>
  );
});

function CardContent({
  node,
  path,
  title,
  messages,
}: {
  node: CanvasNode;
  path: string;
  title: string;
  messages: Messages;
}) {
  const { openNote, openWeb } = useAppStore.getState();
  switch (node.type) {
    case 'text':
      return <MarkdownView text={node.text} path={path} />;
    case 'file': {
      const { file, subpath } = node;
      if (NOTE_EXTENSION.test(file)) return <EmbeddedNote path={file} subpath={subpath} />;
      if (imageTypeOf(file) !== null) {
        return <VaultImage path={file} alt={title} size={null} messages={messages} />;
      }
      return (
        <OpenButton
          title={title}
          messages={messages}
          onOpen={(inNewTab) =>
            DOCUMENT_EXTENSION.test(file)
              ? openNote(file, inNewTab)
              : window.grafo.invoke('entry:reveal', file)
          }
        />
      );
    }
    case 'link':
      return (
        <>
          <OpenButton
            title={title}
            messages={messages}
            // Otras aplicaciones pueden haber escrito aquí cualquier cosa.
            onOpen={isWebUrl(node.url) ? () => openWeb(node.url) : null}
          />
          <small>{node.url}</small>
        </>
      );
    default:
      return <p className="muted">{title}</p>;
  }
}

function OpenButton({
  title,
  messages,
  onOpen: open,
}: {
  title: string;
  messages: Messages;
  onOpen: ((inNewTab: boolean) => unknown) | null;
}) {
  return (
    <button
      type="button"
      className="card-link"
      aria-label={messages.canvas.open(title)}
      disabled={open === null}
      {...(open && onOpen(open))}
    >
      <strong>{title}</strong>
      <OpenIcon />
    </button>
  );
}

function CardField({
  node,
  onEdit,
  onEditEnd,
  messages,
}: Pick<Props, 'node' | 'onEdit' | 'onEditEnd' | 'messages'>) {
  if (node.type === 'text') {
    return (
      <EditField
        label={messages.canvas.cardText}
        value={node.text}
        isMultiline
        onChange={(text) => {
          onEdit(node.id, 'text', text);
        }}
        onEnd={onEditEnd}
      />
    );
  }
  const isGroup = node.type === 'group';
  return (
    <EditField
      label={isGroup ? messages.canvas.groupName : messages.canvas.cardUrl}
      value={node.type === 'link' ? node.url : node.type === 'group' ? node.label : ''}
      placeholder={isGroup ? '' : 'https://'}
      onChange={(value) => {
        onEdit(node.id, isGroup ? 'label' : 'url', value);
      }}
      onEnd={onEditEnd}
    />
  );
}

/** Se aplica en cada tecla: lo escrito se guarda aunque la aplicación se cierre de golpe. */
export function EditField({
  label,
  value,
  placeholder,
  isMultiline = false,
  onChange,
  onEnd,
}: {
  label: string;
  value: string;
  placeholder?: string;
  isMultiline?: boolean;
  onChange: (value: string) => void;
  onEnd: () => void;
}) {
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    const end = field.current?.value.length ?? 0;
    field.current?.setSelectionRange(end, end);
  }, []);
  const Tag = isMultiline ? 'textarea' : 'input';
  return (
    <Tag
      ref={field}
      className="card-field"
      aria-label={label}
      placeholder={placeholder}
      spellCheck={false}
      value={value}
      onChange={(event: { target: { value: string } }) => {
        onChange(event.target.value);
      }}
      onBlur={onEnd}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== 'Escape' && (isMultiline || event.key !== 'Enter')) return;
        event.preventDefault();
        event.stopPropagation();
        // El foco vuelve al canvas, para seguir con el teclado.
        event.currentTarget.closest<HTMLElement>('.canvas-board')?.focus();
      }}
    />
  );
}
