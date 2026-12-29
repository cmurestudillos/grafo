import { lazy, Suspense, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, PointerEvent } from 'react';
import type { Messages } from '../../shared/i18n';
import {
  activeTabOf,
  entryOf,
  measure,
  type Divider,
  type Group,
  type Rect,
  type Side,
} from '../../shared/layout';
import { CANVAS_EXTENSION, noteNameOf } from '../../shared/paths';
import { NotePane } from './NotePane';
import { useAppStore } from './store';
import { TabBar } from './TabBar';
import { TitleStrip } from './TitleStrip';

/** Sigma solo se carga si se abre un grafo. */
const GraphPane = lazy(() => import('./graph/GraphPane'));
const CanvasPane = lazy(() => import('./canvas/CanvasPane'));

/** Parte del panel, desde cada borde, en la que soltar una pestaña lo divide. */
const EDGE = 0.25;
const KEYBOARD_STEP = 0.05;

const percent = (part: number): string => `${part * 100}%`;
/** Las sumas de tamaños no siempre dan 1 exacto. */
const ROUNDING = 0.001;
const placeOf = ({ left, top, width, height }: Rect) => ({
  left: percent(left),
  top: percent(top),
  width: percent(width),
  height: percent(height),
});

/** Paneles con sus pestañas. */
export function Workspace({ messages }: { messages: Messages }) {
  const layout = useAppStore((state) => state.layout);
  const container = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const { groups, dividers } = measure(layout.root);

  return (
    <div className="workspace" ref={container}>
      {groups.map(({ group, rect }) => (
        <Pane
          key={group.id}
          group={group}
          rect={rect}
          isFocused={group.id === layout.focused}
          isOnly={groups.length === 1}
          dragged={dragged}
          onDrag={setDragged}
          messages={messages}
        />
      ))}
      {dividers.map((divider) => (
        <PaneDivider
          key={`${divider.split.id} ${divider.index}`}
          divider={divider}
          sizeOf={() => container.current?.getBoundingClientRect() ?? null}
          messages={messages}
        />
      ))}
    </div>
  );
}

interface PaneProps {
  group: Group;
  rect: Rect;
  isFocused: boolean;
  isOnly: boolean;
  /** Pestaña que se está arrastrando. */
  dragged: string | null;
  onDrag: (tab: string | null) => void;
  messages: Messages;
}

function Pane({ group, rect, isFocused, isOnly, dragged, onDrag, messages }: PaneProps) {
  const tab = activeTabOf(group);
  const entry = entryOf(tab);
  const note = useAppStore((state) => (entry ? state.notes.get(entry.path) : undefined));
  const name = tab?.graph
    ? messages.graphs[tab.graph]
    : entry
      ? noteNameOf(entry.path)
      : messages.emptyTab;
  const classes = ['pane'];
  if (isFocused && !isOnly) classes.push('focused');
  const isAtTop = rect.top < ROUNDING;
  if (isAtTop) classes.push('at-top');
  if (isAtTop && rect.left + rect.width > 1 - ROUNDING) classes.push('at-corner');
  const { focusPane } = useAppStore.getState();
  const focus = (): void => {
    focusPane(group.id);
  };

  return (
    <div
      className={classes.join(' ')}
      style={placeOf(rect)}
      role="group"
      aria-label={messages.notePane(name)}
      data-group={group.id}
      // Antes que lo que haya dentro: los botones actúan sobre el panel activo.
      onPointerDownCapture={focus}
      onFocusCapture={focus}
    >
      {group.tabs.length > 0 ? (
        <TabBar group={group} dragged={dragged} onDrag={onDrag} messages={messages} />
      ) : (
        isAtTop && <TitleStrip />
      )}
      <div className="pane-body">
        {tab?.graph ? (
          <Suspense>
            <GraphPane key={tab.graph} kind={tab.graph} messages={messages} />
          </Suspense>
        ) : tab && entry && note && CANVAS_EXTENSION.test(note.path) ? (
          <Suspense>
            <CanvasPane
              key={`${entry.id} ${note.path}`}
              tab={tab}
              entry={entry}
              note={note}
              isFocused={isFocused}
              messages={messages}
            />
          </Suspense>
        ) : tab && entry && note ? (
          <NotePane
            key={entry.id}
            tab={tab}
            entry={entry}
            note={note}
            isFocused={isFocused}
            messages={messages}
          />
        ) : (
          <p className="no-note">{messages.noOpenNote}</p>
        )}
        {dragged !== null && <DropZone group={group} dragged={dragged} onDrag={onDrag} />}
      </div>
    </div>
  );
}

type Place = Side | 'center';

/** Cubre el panel mientras se arrastra una pestaña: el editor también acepta cosas soltadas. */
function DropZone({
  group,
  dragged,
  onDrag,
}: Pick<PaneProps, 'group' | 'onDrag'> & { dragged: string }) {
  const [place, setPlace] = useState<Place | null>(null);
  const isOwn = group.tabs.some(({ id }) => id === dragged);

  const placeAt = (event: DragEvent): Place | null => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - left) / width;
    const y = (event.clientY - top) / height;
    const distances: [Side, number][] = [
      ['left', x],
      ['right', 1 - x],
      ['top', y],
      ['bottom', 1 - y],
    ];
    const [side, distance] = distances.reduce((a, b) => (b[1] < a[1] ? b : a));
    // Separar del panel su única pestaña, o dejarla donde estaba, no cambia nada.
    if (distance < EDGE) return isOwn && group.tabs.length === 1 ? null : side;
    return isOwn ? null : 'center';
  };

  return (
    <div
      className="drop-zone"
      onDragOver={(event) => {
        const next = placeAt(event);
        setPlace(next);
        if (next !== null) event.preventDefault();
      }}
      onDragLeave={() => {
        setPlace(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const target = placeAt(event);
        const { moveTab, splitWith } = useAppStore.getState();
        onDrag(null);
        if (target === 'center') void moveTab(dragged, group.id);
        else if (target !== null) void splitWith(dragged, group.id, target);
      }}
    >
      {place !== null && <div className={`drop-place ${place}`} />}
    </div>
  );
}

interface DividerProps {
  divider: Divider;
  sizeOf: () => DOMRect | null;
  messages: Messages;
}

function PaneDivider({ divider: { split, index, rect, area }, sizeOf, messages }: DividerProps) {
  const { resizePane } = useAppStore.getState();
  const start = useRef<{ pointer: number; size: number } | null>(null);
  const isRow = split.direction === 'row';
  const size = split.sizes[index] ?? 0;
  const pointerOf = (event: PointerEvent): number => (isRow ? event.clientX : event.clientY);

  const onPointerMove = (event: PointerEvent): void => {
    const container = sizeOf();
    if (start.current === null || container === null) return;
    const length = isRow ? area.width * container.width : area.height * container.height;
    const wanted = start.current.size + (pointerOf(event) - start.current.pointer) / length;
    resizePane(split.id, index, wanted - size);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const [less, more] = isRow ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (event.key !== less && event.key !== more) return;
    event.preventDefault();
    resizePane(split.id, index, event.key === more ? KEYBOARD_STEP : -KEYBOARD_STEP);
  };

  const stop = (): void => {
    start.current = null;
  };

  return (
    <div
      className={`divider ${split.direction}`}
      style={{
        left: percent(rect.left),
        top: percent(rect.top),
        ...(isRow ? { height: percent(rect.height) } : { width: percent(rect.width) }),
      }}
      role="separator"
      tabIndex={0}
      aria-label={messages.divider}
      aria-orientation={isRow ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(size * 100)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { pointer: pointerOf(event), size };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onKeyDown={onKeyDown}
    />
  );
}
