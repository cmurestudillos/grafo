import { useEffect, useMemo, useRef, useState } from 'react';
import { selectGraph, type GraphData, type ShownGraph } from '../../../shared/graph';
import type { Messages } from '../../../shared/i18n';
import { visiblePaths, type GraphKind } from '../../../shared/layout';
import { wantsNewTab } from '../commands';
import { FitIcon, MinusIcon, PlusIcon, SlidersIcon } from '../icons';
import { useAppStore, type AppState } from '../store';
import { GraphControls } from './GraphControls';
import { GraphView, type GraphMemory } from './renderer';

interface Props {
  kind: GraphKind;
  messages: Messages;
}

/** Posiciones de los grafos que se han dejado de ver, por bóveda y tipo. */
const memories = new Map<string, GraphMemory>();

/** La última nota activa: al pulsar en el grafo, el panel activo deja de ser el de la nota. */
function activeNoteOf({ vault, recentNotes, layout }: AppState): string | null {
  const existing = new Set(vault?.notes.map(({ path }) => path));
  return [...recentNotes, ...visiblePaths(layout)].find((path) => existing.has(path)) ?? null;
}

export default function GraphPane({ kind, messages }: Props) {
  const data = useGraphData();
  const settings = useAppStore((state) => state.graphSettings);
  const vault = useAppStore((state) => state.vault?.path);
  const active = useAppStore((state) => (kind === 'local' ? activeNoteOf(state) : null));
  const [areControlsOpen, setAreControlsOpen] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<GraphView | null>(null);

  const shown = useMemo((): ShownGraph | null => {
    if (data === null) return null;
    if (kind === 'local' && active === null) return { nodes: [], links: [], center: null };
    return selectGraph(data, settings, active);
    // Las fuerzas no cambian lo que se ve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    data,
    kind,
    active,
    settings.tag,
    settings.folder,
    settings.orphans,
    settings.attachments,
    settings.groups,
    settings.depth,
  ]);

  const key = JSON.stringify([vault, kind]);
  useEffect(() => {
    if (container.current === null) return;
    try {
      const created = new GraphView(container.current, memories.get(key) ?? null, {
        onOpen: (path, event) => {
          const { openNote } = useAppStore.getState();
          const inNewTab = 'button' in event && wantsNewTab(event);
          if (isNotePath(path)) void openNote(path, inNewTab);
          else void window.grafo.invoke('entry:reveal', path);
        },
      });
      view.current = created;
      return () => {
        view.current = null;
        memories.set(key, created.destroy());
      };
    } catch (error) {
      // Sin WebGL no se puede dibujar, pero el resto de la aplicación funciona.
      console.error('[graph]', error);
      setHasFailed(true);
      return;
    }
  }, [key]);

  const { forces } = settings;
  const lastForces = useRef(forces);
  useEffect(() => {
    if (shown) view.current?.show(shown, lastForces.current);
  }, [shown, key]);
  useEffect(() => {
    if (lastForces.current === forces) return;
    lastForces.current = forces;
    view.current?.setForces(forces);
  }, [forces]);

  const isEmpty = shown?.nodes.length === 0;
  return (
    <section className="graph" aria-label={messages.graphs[kind]}>
      <div className="graph-canvas" ref={container} />
      {(hasFailed || isEmpty) && (
        <p className="no-note">
          {hasFailed
            ? messages.graphFailed
            : kind === 'local' && active === null
              ? messages.graphNeedsNote
              : messages.graphEmpty}
        </p>
      )}
      <div className="graph-tools">
        <button
          type="button"
          className="icon-button"
          aria-label={messages.graphControls}
          title={messages.graphControls}
          aria-expanded={areControlsOpen}
          onClick={() => {
            setAreControlsOpen(!areControlsOpen);
          }}
        >
          <SlidersIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={messages.zoomIn}
          title={messages.zoomIn}
          onClick={() => view.current?.zoom(true)}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={messages.zoomOut}
          title={messages.zoomOut}
          onClick={() => view.current?.zoom(false)}
        >
          <MinusIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={messages.fitGraph}
          title={messages.fitGraph}
          onClick={() => view.current?.fit()}
        >
          <FitIcon />
        </button>
      </div>
      {areControlsOpen && <GraphControls kind={kind} data={data} messages={messages} />}
      <small className="graph-count" role="status">
        {shown && messages.graphCount(shown.nodes.length, shown.links.length)}
      </small>
    </section>
  );
}

function isNotePath(path: string): boolean {
  return useAppStore.getState().vault?.notes.some((note) => note.path === path) ?? false;
}

/** Al día con el índice. `null` hasta la primera respuesta. */
function useGraphData(): GraphData | null {
  const indexStatus = useAppStore((state) => state.indexStatus);
  const revision = indexStatus?.state === 'ready' ? indexStatus : null;
  const [data, setData] = useState<GraphData | null>(null);

  useEffect(() => {
    if (revision === null) return;
    let isCurrent = true;
    void window.grafo.invoke('graph:data').then((reply) => {
      if (!isCurrent || !reply.ok) return;
      const { value } = reply;
      // Al escribir en una nota casi nunca cambian sus enlaces: entonces no hay nada que redibujar.
      setData((previous) =>
        JSON.stringify(previous) === JSON.stringify(value) ? previous : value,
      );
    });
    return () => {
      isCurrent = false;
    };
  }, [revision]);

  return data;
}
