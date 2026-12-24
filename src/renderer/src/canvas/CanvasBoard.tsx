import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import {
  addEdge,
  addNodes,
  changeEdge,
  changeNode,
  changeNodes,
  duplicateNodes,
  edgesOf,
  newId,
  nodesOf,
  removeItems,
  serializeCanvas,
  SIDES,
  withContents,
  type CanvasData,
  type CanvasNode,
  type CardSide,
  type FieldChange,
} from '../../../shared/canvas';
import type { Messages } from '../../../shared/i18n';
import { DOCUMENT_EXTENSION, noteNameOf } from '../../../shared/paths';
import {
  CardIcon,
  CloseIcon,
  ConnectIcon,
  CopyIcon,
  EditIcon,
  FitIcon,
  GroupIcon,
  MinusIcon,
  NewNoteIcon,
  PlusIcon,
  RedoIcon,
  TrashIcon,
  UndoIcon,
  WebIcon,
} from '../icons';
import { useAppStore } from '../store';
import { CanvasCard, isWebUrl } from './CanvasCard';
import { CanvasEdges, EdgeLabels, useDrawnEdges, type Draft } from './CanvasEdges';
import { DRAGGED_FILE } from './dragged';
import {
  boundsOf,
  centerOf,
  containsPoint,
  CORNERS,
  fitView,
  overlaps,
  rectBetween,
  resizeRect,
  sideTowards,
  toCanvas,
  zoomAt,
  type Point,
  type Rect,
  type Size,
  type View,
} from './geometry';
import type { CanvasHistory } from './history';

/** Por entrada del historial, hasta que se cierre la ventana. */
const views = new Map<string, View>();

const DRAG_THRESHOLD = 4;
const ZOOM_STEP = 1.25;
/** Por debajo de esta escala, el texto de las tarjetas no se lee. */
const DISTANT_ZOOM = 0.3;
/** Se pinta un poco más de lo que se ve, para que al desplazarse no aparezca vacío. */
const OVERSCAN = 200;
const TEXT_CARD: Size = { width: 260, height: 120 };
const FILE_CARD: Size = { width: 400, height: 400 };
const LINK_CARD: Size = { width: 300, height: 90 };
const GROUP_CARD: Size = { width: 460, height: 320 };
const GROUP_MARGIN = 24;
const OFFSET = 24;
const COLORS = ['1', '2', '3', '4', '5', '6'] as const;

interface Selection {
  nodes: ReadonlySet<string>;
  edge: string | null;
}
const NOTHING: Selection = { nodes: new Set(), edge: null };

/** Lo que se está haciendo con el puntero. No cambia el archivo hasta soltar. */
type Gesture =
  | { kind: 'move'; ids: ReadonlySet<string>; delta: Point }
  | { kind: 'resize'; id: string; rect: Rect }
  | { kind: 'select'; rect: Rect }
  | { kind: 'connect'; draft: Draft; target: string | null };

interface Props {
  entry: string;
  path: string;
  data: CanvasData;
  history: CanvasHistory;
  isFocused: boolean;
  messages: Messages;
}

const isTyping = (target: EventTarget): boolean =>
  target instanceof HTMLElement && target.closest('input, textarea') !== null;

export function CanvasBoard({ entry, path, data, history, isFocused, messages }: Props) {
  const texts = messages.canvas;
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [savedView, setView] = useState<View | null>(() => views.get(entry) ?? null);
  const [selection, setSelection] = useState(NOTHING);
  const [editing, setEditing] = useState<string | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const { canUndo, canRedo } = useSyncExternalStore(history.subscribe, () => history.state);
  /** Abandona el gesto en curso. */
  const cancel = useRef<(() => void) | null>(null);
  /** El clic con el que acaba un arrastre no debe abrir lo que haya debajo. */
  const hasDragged = useRef(false);

  const nodes = useMemo(() => nodesOf(data), [data]);
  const edges = useMemo(() => edgesOf(data), [data]);
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const rects = useMemo(() => {
    const places = new Map<string, Rect>(nodes.map((node) => [node.id, node]));
    if (gesture?.kind === 'resize') places.set(gesture.id, gesture.rect);
    if (gesture?.kind === 'move') {
      for (const id of gesture.ids) {
        const node = byId.get(id);
        if (node) places.set(id, moved(node, gesture.delta));
      }
    }
    return places;
  }, [nodes, byId, gesture]);
  const drawn = useDrawnEdges(edges, rects);

  // Al deshacer, o si cambia el archivo, algo de lo seleccionado puede no existir.
  const selectedNodes = nodes.filter(({ id }) => selection.nodes.has(id));
  const selectedEdge = edges.find(({ id }) => id === selection.edge) ?? null;

  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) return;
    const measure = (): void => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancel.current?.();
    };
  }, []);

  // La primera vez se ve todo. Después, la vista solo cambia si se mueve.
  if (savedView === null && size !== null && size.width > 0) setView(fitView(nodes, size));
  const view = savedView ?? { x: 0, y: 0, zoom: 1 };
  useEffect(() => {
    if (savedView !== null) views.set(entry, savedView);
  }, [entry, savedView]);

  const save = useCallback(() => {
    const { document } = history.state;
    // Se fija el documento: el guardado puede llegar cuando ya haya otro cambio.
    if (document) useAppStore.getState().editNote(path, () => serializeCanvas(document));
  }, [history, path]);

  const commit = useCallback(
    (update: (current: CanvasData) => CanvasData, key?: string): void => {
      if (history.change(update, key)) save();
    },
    [history, save],
  );

  const undo = (): void => {
    if (history.undo()) save();
  };
  const redo = (): void => {
    if (history.redo()) save();
  };

  const focusRequested = useAppStore((state) => state.focusRequested);
  useEffect(() => {
    if (!focusRequested || !isFocused) return;
    root.current?.focus();
    useAppStore.getState().noteFocused();
  }, [focusRequested, isFocused]);

  const selectNodes = (ids: Iterable<string>): void => {
    setSelection({ nodes: new Set(ids), edge: null });
  };

  /** Añade una tarjeta centrada en ese punto, o en mitad de la vista. */
  const addCard = (fields: FieldChange, card: Size, at?: Point): string => {
    const middle = toCanvas(view, { x: (size?.width ?? 0) / 2, y: (size?.height ?? 0) / 2 });
    const center = at ?? middle;
    let x = Math.round(center.x - card.width / 2);
    let y = Math.round(center.y - card.height / 2);
    // Encima de otra parecería que no se ha añadido nada.
    while (nodes.some((node) => node.x === x && node.y === y)) {
      x += OFFSET;
      y += OFFSET;
    }
    const id = newId();
    commit((current) => addNodes(current, [{ id, ...fields, x, y, ...card }]));
    selectNodes([id]);
    return id;
  };

  const addText = (at?: Point): void => {
    setEditing(addCard({ type: 'text', text: '' }, TEXT_CARD, at));
  };

  const addFile = (file: string, at?: Point): void => {
    addCard({ type: 'file', file }, FILE_CARD, at);
  };

  const addGroup = (): void => {
    const bounds = boundsOf(selectedNodes);
    if (bounds === null) {
      const center = toCanvas(view, { x: (size?.width ?? 0) / 2, y: (size?.height ?? 0) / 2 });
      bringGroup({
        x: center.x - GROUP_CARD.width / 2,
        y: center.y - GROUP_CARD.height / 2,
        ...GROUP_CARD,
      });
      return;
    }
    bringGroup({
      x: bounds.x - GROUP_MARGIN,
      y: bounds.y - GROUP_MARGIN,
      width: bounds.width + 2 * GROUP_MARGIN,
      height: bounds.height + 2 * GROUP_MARGIN,
    });
  };

  const bringGroup = ({ x, y, width, height }: Rect): void => {
    const id = newId();
    const box = { x: Math.round(x), y: Math.round(y), width, height };
    commit((current) => addNodes(current, [{ id, type: 'group', ...box, label: '' }], true));
    selectNodes([id]);
    setEditing(id);
  };

  // La nota elegida en la ventana de búsqueda.
  const cardRequest = useAppStore((state) => state.cardRequest);
  const latest = useRef(addFile);
  latest.current = addFile;
  useEffect(() => {
    if (cardRequest === null || !isFocused) return;
    useAppStore.getState().requestCard(null);
    latest.current(cardRequest);
    root.current?.focus();
  }, [cardRequest, isFocused]);

  const removeSelected = (): void => {
    const ids = new Set(selectedNodes.map(({ id }) => id));
    if (selectedEdge) ids.add(selectedEdge.id);
    if (ids.size === 0) return;
    commit((current) => removeItems(current, ids));
    setSelection(NOTHING);
    root.current?.focus();
  };

  const duplicate = (): void => {
    if (selectedNodes.length === 0) return;
    const ids = withContents(nodes, new Set(selectedNodes.map(({ id }) => id)));
    let copies: string[] = [];
    commit((current) => {
      const result = duplicateNodes(current, ids, OFFSET);
      ({ copies } = result);
      return result.data;
    });
    selectNodes(copies);
  };

  const connect = (
    from: Pick<CanvasNode, 'id'>,
    fromSide: CardSide,
    to: Pick<CanvasNode, 'id'>,
    toSide: CardSide,
  ): void => {
    const id = newId();
    commit((current) =>
      addEdge(current, { id, fromNode: from.id, fromSide, toNode: to.id, toSide }),
    );
    setSelection({ nodes: new Set(), edge: id });
  };

  const paint = (color: string | undefined): void => {
    if (selectedEdge) commit((current) => changeEdge(current, selectedEdge.id, { color }));
    else {
      const changes = new Map(selectedNodes.map(({ id }) => [id, { color }]));
      commit((current) => changeNodes(current, changes));
    }
  };

  const pointOf = (event: Pick<globalThis.MouseEvent, 'clientX' | 'clientY'>): Point => {
    const { left, top } = root.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return { x: event.clientX - left, y: event.clientY - top };
  };

  /**
   * Sigue el puntero hasta que se suelte. Escucha en la ventana, porque capturarlo impediría pulsar
   * los enlaces de las tarjetas.
   */
  const track = (
    start: PointerEvent,
    onMove: (delta: Point, point: Point) => void,
    onEnd: (hasMoved: boolean) => void,
  ): void => {
    cancel.current?.();
    const controller = new AbortController();
    const { signal } = controller;
    let hasMoved = false;
    const stop = (): void => {
      controller.abort();
      cancel.current = null;
      hasDragged.current = hasMoved;
      setGesture(null);
    };
    cancel.current = stop;
    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== start.pointerId) return;
        const delta = { x: event.clientX - start.clientX, y: event.clientY - start.clientY };
        if (!hasMoved && Math.hypot(delta.x, delta.y) < DRAG_THRESHOLD) return;
        hasMoved = true;
        onMove(delta, pointOf(event));
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== start.pointerId) return;
        stop();
        onEnd(hasMoved);
      },
      { signal },
    );
    window.addEventListener('pointercancel', stop, { signal });
  };

  const startPan = (event: PointerEvent, onClick: () => void): void => {
    track(
      event,
      (delta) => {
        setView({ ...view, x: view.x + delta.x, y: view.y + delta.y });
      },
      (hasMoved) => {
        if (!hasMoved) onClick();
      },
    );
  };

  const startMove = (event: PointerEvent, node: CanvasNode): void => {
    const wasSelected = selection.nodes.has(node.id);
    let picked = new Set([node.id]);
    if (event.shiftKey) {
      picked = new Set(selection.nodes);
      if (!picked.delete(node.id)) picked.add(node.id);
      selectNodes(picked);
    } else if (wasSelected) picked = new Set(selection.nodes);
    else selectNodes(picked);
    if (!picked.has(node.id)) return;

    const ids = withContents(nodes, picked);
    let delta: Point = { x: 0, y: 0 };
    track(
      event,
      ({ x, y }) => {
        delta = { x: Math.round(x / view.zoom), y: Math.round(y / view.zoom) };
        setGesture({ kind: 'move', ids, delta });
      },
      (hasMoved) => {
        if (hasMoved) commit((current) => shift(current, ids, delta));
        else if (wasSelected && !event.shiftKey) selectNodes([node.id]);
      },
    );
  };

  const startResize = (event: PointerEvent, node: CanvasNode, corner: string): void => {
    const known = CORNERS.find((option) => option === corner);
    if (known === undefined) return;
    let rect: Rect = node;
    track(
      event,
      ({ x, y }) => {
        rect = resizeRect(node, known, { x: x / view.zoom, y: y / view.zoom });
        setGesture({ kind: 'resize', id: node.id, rect });
      },
      (hasMoved) => {
        const { x, y, width, height } = rect;
        if (hasMoved) commit((current) => changeNode(current, node.id, { x, y, width, height }));
      },
    );
  };

  const startConnection = (event: PointerEvent, node: CanvasNode, value: string): void => {
    const side = SIDES.find((option) => option === value);
    if (side === undefined) return;
    let end: { target: CanvasNode; side: CardSide } | null = null;
    track(
      event,
      (_delta, point) => {
        const to = toCanvas(view, point);
        // Lo de encima, y las tarjetas antes que el grupo en el que están.
        const under = nodes.filter((other) => other.id !== node.id && containsPoint(other, to));
        const target = under.findLast(({ type }) => type !== 'group') ?? under.at(-1) ?? null;
        end = target && { target, side: sideTowards(target, to) };
        setGesture({
          kind: 'connect',
          draft: { from: node, side, to },
          target: target?.id ?? null,
        });
      },
      () => {
        if (end) connect(node, side, end.target, end.side);
      },
    );
  };

  const startSelection = (event: PointerEvent): void => {
    const start = toCanvas(view, pointOf(event));
    let found = new Set(selection.nodes);
    track(
      event,
      (_delta, point) => {
        const rect = rectBetween(start, toCanvas(view, point));
        const inside = nodes.filter((node) =>
          // Un grupo solo si se rodea entero: si no, sería fácil llevárselo sin querer.
          node.type === 'group'
            ? containsPoint(rect, node) &&
              containsPoint(rect, { x: node.x + node.width, y: node.y + node.height })
            : overlaps(rect, node),
        );
        found = new Set([...selection.nodes, ...inside.map(({ id }) => id)]);
        setGesture({ kind: 'select', rect });
        selectNodes(found);
      },
      () => undefined,
    );
  };

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Element;
    hasDragged.current = false;
    if (isTyping(target) || target.closest('.canvas-tools')) return;
    if (event.button === 1) {
      startPan(event, () => undefined);
      return;
    }
    if (event.button !== 0) return;
    root.current?.focus({ preventScroll: true });
    const { node: id } = target.closest<HTMLElement>('[data-node]')?.dataset ?? {};
    const edge = target.closest<HTMLElement | SVGElement>('[data-edge]')?.dataset['edge'];
    const { side, corner } = (target as HTMLElement).dataset;
    const node = id === undefined ? undefined : byId.get(id);
    if (node && side !== undefined) startConnection(event, node, side);
    else if (node && corner !== undefined) startResize(event, node, corner);
    else if (node) startMove(event, node);
    else if (edge !== undefined) setSelection({ nodes: new Set(), edge });
    else if (event.shiftKey) startSelection(event);
    else {
      startPan(event, () => {
        setSelection(NOTHING);
      });
    }
  };

  const edit = (node: CanvasNode): void => {
    if (node.type === 'file') {
      if (DOCUMENT_EXTENSION.test(node.file)) void useAppStore.getState().openNote(node.file);
    } else if (node.type !== 'unknown') setEditing(node.id);
  };

  const onDoubleClick = (event: MouseEvent): void => {
    const target = event.target as Element;
    if (isTyping(target) || target.closest('.canvas-tools, a, button')) return;
    const edge = target.closest<HTMLElement | SVGElement>('[data-edge]')?.dataset['edge'];
    if (edge !== undefined) {
      setEditing(edge);
      return;
    }
    const node = byId.get(target.closest<HTMLElement>('[data-node]')?.dataset['node'] ?? '');
    // Dentro de un grupo se añade una tarjeta; su nombre se cambia en el propio nombre.
    if (!node || (node.type === 'group' && !target.closest('.group-label'))) {
      addText(toCanvas(view, pointOf(event)));
    } else edit(node);
  };

  const zoom = (factor: number): void => {
    if (size) setView(zoomAt(view, { x: size.width / 2, y: size.height / 2 }, factor));
  };

  // React registra la rueda como pasiva, y entonces no se puede evitar el zoom de la página.
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent): void => {
      const target = event.target as Element;
      const isZoom = event.ctrlKey || event.metaKey;
      if (!isZoom && canScroll(target)) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      // Con una rueda normal, Mayús desplaza a los lados.
      const isSideways = event.shiftKey && event.deltaX === 0;
      const x = (isSideways ? event.deltaY : event.deltaX) * unit;
      const y = (isSideways ? 0 : event.deltaY) * unit;
      const { left, top } = element.getBoundingClientRect();
      const point = { x: event.clientX - left, y: event.clientY - top };
      setView((current) => {
        if (current === null) return current;
        if (!isZoom) return { ...current, x: current.x - x, y: current.y - y };
        return zoomAt(current, point, Math.exp(-Math.max(-40, Math.min(40, y)) * 0.01));
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as Element;
    if (isTyping(target)) return;
    const isMod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (event.key === 'Escape') {
      if (cancel.current) cancel.current();
      else setSelection(NOTHING);
    } else if (isMod && key === 'z') (event.shiftKey ? redo : undo)();
    else if (isMod && key === 'y') redo();
    else if (isMod && key === 'a') selectNodes(nodes.map(({ id }) => id));
    else if (isMod && key === 'd' && !event.shiftKey) duplicate();
    else if (isMod || event.altKey) return;
    else if (event.key in ARROWS) {
      const step = ARROWS[event.key as keyof typeof ARROWS];
      const distance = event.shiftKey ? 50 : 10;
      const delta = { x: step.x * distance, y: step.y * distance };
      if (selectedNodes.length === 0) {
        setView({ ...view, x: view.x - delta.x * 5, y: view.y - delta.y * 5 });
      } else {
        const ids = withContents(nodes, new Set(selectedNodes.map(({ id }) => id)));
        commit((current) => shift(current, ids, delta), 'nudge');
      }
    } else if (target.closest('button')) return;
    else if (event.key === 'Delete' || event.key === 'Backspace') removeSelected();
    else if (event.key === 'Enter') {
      const [node] = selectedNodes;
      if (selectedEdge) setEditing(selectedEdge.id);
      else if (node && selectedNodes.length === 1) edit(node);
    } else return;
    event.preventDefault();
  };

  const onPaste = (event: ClipboardEvent): void => {
    if (isTyping(event.target)) return;
    event.preventDefault();
    const files = [...event.clipboardData.files];
    if (files.length > 0) {
      void addImages(files);
      return;
    }
    const text = event.clipboardData.getData('text/plain').trim();
    if (text === '') return;
    if (isWebUrl(text)) addCard({ type: 'link', url: text }, LINK_CARD);
    else addCard({ type: 'text', text }, TEXT_CARD);
  };

  const addImages = async (files: readonly File[], at?: Point): Promise<void> => {
    let place = at;
    for (const file of files) {
      const saved = await useAppStore.getState().saveImage(file);
      if (saved === null) continue;
      latest.current(saved, place);
      if (place) place = { x: place.x + OFFSET, y: place.y + OFFSET };
    }
  };

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    const at = toCanvas(view, pointOf(event));
    const file = event.dataTransfer.getData(DRAGGED_FILE);
    if (file !== '') addFile(file, at);
    else void addImages([...event.dataTransfer.files], at);
    root.current?.focus();
  };

  const onEditCard = useCallback(
    (id: string, field: string, value: string) => {
      commit((current) => changeNode(current, id, { [field]: value }), `${field} ${id}`);
    },
    [commit],
  );
  const onEditEdge = useCallback(
    (id: string, label: string) => {
      const change = { label: label === '' ? undefined : label };
      commit((current) => changeEdge(current, id, change), `label ${id}`);
    },
    [commit],
  );
  const onEditEnd = useCallback(() => {
    history.endStep();
    setEditing(null);
  }, [history]);

  const shownArea: Rect = {
    ...toCanvas(view, { x: -OVERSCAN, y: -OVERSCAN }),
    width: ((size?.width ?? 0) + 2 * OVERSCAN) / view.zoom,
    height: ((size?.height ?? 0) + 2 * OVERSCAN) / view.zoom,
  };
  const cards = nodes.flatMap((node) => {
    const rect = rects.get(node.id) ?? node;
    if (node.id !== editing && !overlaps(rect, shownArea)) return [];
    return [
      <CanvasCard
        key={node.id}
        node={node}
        rect={rect}
        path={path}
        isSelected={selection.nodes.has(node.id)}
        isEditing={node.id === editing}
        isDistant={view.zoom < DISTANT_ZOOM}
        isTarget={gesture?.kind === 'connect' && gesture.target === node.id}
        onEdit={onEditCard}
        onEditEnd={onEditEnd}
        messages={messages}
      />,
    ];
  });
  const isGroupCard = (card: (typeof cards)[number]): boolean =>
    (card.props as { node: CanvasNode }).node.type === 'group';

  const [first, second] = selectedNodes;
  const color = selectedEdge ? selectedEdge.color : (first?.color ?? null);
  const editable = selectedEdge ?? (selectedNodes.length === 1 ? first : undefined);

  return (
    <div
      ref={root}
      className={gesture ? 'canvas-board busy' : 'canvas-board'}
      role="application"
      aria-label={texts.label(noteNameOf(path))}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onMouseDown={(event) => {
        // El foco se queda en el tablero, y arrastrar no selecciona texto.
        if (!isTyping(event.target)) event.preventDefault();
      }}
      onClickCapture={(event) => {
        if (!hasDragged.current) return;
        hasDragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onFocus={(event) => {
        // Con el tabulador se llega a las tarjetas y a las conexiones.
        const { node, edge } = (event.target as HTMLElement | SVGElement).dataset;
        if (node !== undefined) selectNodes([node]);
        else if (edge !== undefined) setSelection({ nodes: new Set(), edge });
      }}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDragOver={(event) => {
        const { types } = event.dataTransfer;
        if (!types.includes(DRAGGED_FILE) && !types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
    >
      {savedView !== null && (
        <div
          className="canvas-world"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {cards.filter(isGroupCard)}
          <CanvasEdges
            drawn={drawn}
            nodes={byId}
            selected={selection.edge}
            draft={gesture?.kind === 'connect' ? gesture.draft : null}
            messages={messages}
          />
          {cards.filter((card) => !isGroupCard(card))}
          <EdgeLabels
            drawn={drawn}
            editing={editing}
            onEdit={onEditEdge}
            onEditEnd={onEditEnd}
            messages={messages}
          />
          {gesture?.kind === 'select' && (
            <div
              className="canvas-marquee"
              style={{
                left: gesture.rect.x,
                top: gesture.rect.y,
                width: gesture.rect.width,
                height: gesture.rect.height,
              }}
            />
          )}
        </div>
      )}
      {nodes.length === 0 && <p className="canvas-hint">{texts.hint}</p>}

      {(selectedNodes.length > 0 || selectedEdge) && !editing && (
        <div className="canvas-tools selection" role="toolbar" aria-label={texts.selection}>
          <button
            type="button"
            className="swatch none"
            aria-label={texts.noColor}
            title={texts.noColor}
            aria-pressed={color === null}
            onClick={() => {
              paint(undefined);
            }}
          >
            <CloseIcon />
          </button>
          {COLORS.map((option, index) => (
            <button
              key={option}
              type="button"
              className="swatch"
              style={{ background: `var(--canvas-${option})` }}
              aria-label={texts.colors[index]}
              title={texts.colors[index]}
              aria-pressed={color === option}
              onClick={() => {
                paint(option);
              }}
            />
          ))}
          {selectedEdge && (
            <>
              <Tool
                label={texts.startArrow}
                isPressed={selectedEdge.fromArrow}
                onClick={() => {
                  const fromEnd = selectedEdge.fromArrow ? undefined : 'arrow';
                  commit((current) => changeEdge(current, selectedEdge.id, { fromEnd }));
                }}
              >
                <span aria-hidden="true">←</span>
              </Tool>
              <Tool
                label={texts.endArrow}
                isPressed={selectedEdge.toArrow}
                onClick={() => {
                  const toEnd = selectedEdge.toArrow ? 'none' : undefined;
                  commit((current) => changeEdge(current, selectedEdge.id, { toEnd }));
                }}
              >
                <span aria-hidden="true">→</span>
              </Tool>
            </>
          )}
          {editable && !('type' in editable && /file|unknown/.test(editable.type)) && (
            <Tool
              label={texts.edit}
              onClick={() => {
                setEditing(editable.id);
              }}
            >
              <EditIcon />
            </Tool>
          )}
          {first && second && selectedNodes.length === 2 && (
            <Tool
              label={texts.connect}
              onClick={() => {
                const side = sideTowards(first, centerOf(second));
                connect(first, side, second, sideTowards(second, centerOf(first)));
              }}
            >
              <ConnectIcon />
            </Tool>
          )}
          {selectedNodes.length > 0 && (
            <Tool label={texts.duplicate} onClick={duplicate}>
              <CopyIcon />
            </Tool>
          )}
          <Tool label={texts.remove} onClick={removeSelected}>
            <TrashIcon />
          </Tool>
        </div>
      )}

      <div className="canvas-tools main" role="toolbar" aria-label={texts.tools}>
        <Tool
          label={texts.addText}
          onClick={() => {
            addText();
          }}
        >
          <CardIcon />
        </Tool>
        <Tool
          label={texts.addFile}
          onClick={() => {
            useAppStore.getState().openPalette('card');
          }}
        >
          <NewNoteIcon />
        </Tool>
        <Tool
          label={texts.addLink}
          onClick={() => {
            setEditing(addCard({ type: 'link', url: '' }, LINK_CARD));
          }}
        >
          <WebIcon />
        </Tool>
        <Tool label={texts.addGroup} onClick={addGroup}>
          <GroupIcon />
        </Tool>
        <span className="gap" />
        <Tool label={texts.undo} isDisabled={!canUndo} onClick={undo}>
          <UndoIcon />
        </Tool>
        <Tool label={texts.redo} isDisabled={!canRedo} onClick={redo}>
          <RedoIcon />
        </Tool>
        <span className="gap" />
        <Tool
          label={texts.zoomOut}
          onClick={() => {
            zoom(1 / ZOOM_STEP);
          }}
        >
          <MinusIcon />
        </Tool>
        <Tool
          label={texts.zoomIn}
          onClick={() => {
            zoom(ZOOM_STEP);
          }}
        >
          <PlusIcon />
        </Tool>
        <Tool
          label={texts.fit}
          onClick={() => {
            if (size) setView(fitView(nodes, size));
          }}
        >
          <FitIcon />
        </Tool>
      </div>
    </div>
  );
}

const ARROWS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const moved = ({ x, y, width, height }: Rect, delta: Point): Rect => ({
  x: x + delta.x,
  y: y + delta.y,
  width,
  height,
});

function shift(data: CanvasData, ids: ReadonlySet<string>, delta: Point): CanvasData {
  const changes = nodesOf(data)
    .filter(({ id }) => ids.has(id))
    .map(({ id, x, y }): [string, FieldChange] => [id, { x: x + delta.x, y: y + delta.y }]);
  return changeNodes(data, new Map(changes));
}

/** Si la rueda debe desplazar lo que hay dentro de la tarjeta seleccionada. */
function canScroll(target: Element): boolean {
  const area = target.closest('.card-field, .selected .card-content');
  return area !== null && area.scrollHeight > area.clientHeight;
}

function Tool({
  label,
  isPressed,
  isDisabled = false,
  onClick,
  children,
}: {
  label: string;
  isPressed?: boolean;
  isDisabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      aria-pressed={isPressed}
      disabled={isDisabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
