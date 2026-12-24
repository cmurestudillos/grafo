/** Dibuja el grafo con WebGL. React solo le dice qué mostrar. */
import Graph from 'graphology';
import Sigma from 'sigma';
import type { Forces, ShownGraph, ShownNode } from '../../../shared/graph';
import type { ForcesReply, ForcesRequest } from './forces';

interface NodeAttributes {
  x: number;
  y: number;
  size: number;
  label: string;
  /** `null` para el color del tema. */
  group: string | null;
  isNote: boolean;
  isCenter: boolean;
}

interface Position {
  x: number;
  y: number;
}

/** Lo que se conserva de un grafo al dejar de verlo, para no volver a colocarlo. */
export interface GraphMemory {
  positions: ReadonlyMap<string, Position>;
  camera: { x: number; y: number; ratio: number; angle: number } | null;
}

interface Events {
  onOpen: (path: string, event: MouseEvent | TouchEvent) => void;
}

/** Un grafo de dos notas no debe ocupar toda la ventana. */
const MIN_EXTENT = 400;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Al añadir algo a un grafo ya colocado basta con reajustarlo. */
const SMALL_HEAT = 0.3;

/** Con miles de nodos, los de tamaño normal taparían la ventana. */
const scaleOf = (nodes: number): number => Math.min(1, 35 / Math.sqrt(nodes));

/** Con miles de enlaces superpuestos, solo se distingue algo si son casi transparentes. */
const linkOpacityOf = (links: number): number =>
  Math.max(0.06, Math.min(0.35, 6 / Math.sqrt(links)));

function readColors() {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string): string => style.getPropertyValue(name).trim();
  return {
    note: read('--ink-muted'),
    attachment: read('--callout-warning'),
    center: read('--accent'),
    label: read('--ink'),
    raised: read('--paper-raised'),
    font: read('--font-ui'),
  };
}

export class GraphView {
  readonly #graph = new Graph<NodeAttributes>({ type: 'undirected', multi: false });
  readonly #sigma: Sigma<NodeAttributes>;
  readonly #worker: Worker;
  readonly #dark = matchMedia('(prefers-color-scheme: dark)');
  #colors = readColors();
  /** En el orden que conoce el worker. */
  #paths: string[] = [];
  #indexes = new Map<string, number>();
  #links = '';
  #memory: ReadonlyMap<string, Position>;
  #linkOpacity = linkOpacityOf(0);
  #dragged: string | null = null;
  #hovered: string | null = null;
  /** El encuadre deja de seguir al grafo en cuanto el usuario lo mueve. */
  #isFramed: boolean;
  #pending: ForcesReply | null = null;
  #frame = 0;

  constructor(container: HTMLElement, memory: GraphMemory | null, { onOpen }: Events) {
    this.#memory = memory?.positions ?? new Map();
    this.#isFramed = !memory?.camera;
    this.#sigma = new Sigma<NodeAttributes>(this.#graph, container, {
      settings: {
        allowInvalidContainer: true,
        enableNodeDrag: true,
        labelRenderedSizeThreshold: 5,
        labelDensity: 0.7,
        minCameraRatio: 0.02,
        maxCameraRatio: 4,
        stagePadding: 40,
        itemSizesReference: 'screen',
      },
      styles: this.#styles(),
    });
    if (memory?.camera) this.#sigma.getCamera().setState(memory.camera);
    this.#worker = new Worker(new URL('./forces.worker.ts', import.meta.url), { type: 'module' });
    this.#worker.onmessage = ({ data }: MessageEvent<ForcesReply>) => {
      this.#pending = data;
      if (this.#frame === 0) this.#frame = requestAnimationFrame(this.#applyPositions);
    };
    this.#dark.addEventListener('change', this.#restyle);

    this.#sigma.on('clickNode', ({ node, event }) => {
      onOpen(node, event.original);
    });
    this.#sigma.on('downNode', ({ node, event }) => {
      // El botón central no llega como clic.
      if ('button' in event.original && event.original.button === 1) onOpen(node, event.original);
    });
    this.#sigma.on('enterNode', ({ node }) => {
      this.#highlight(node);
    });
    this.#sigma.on('leaveNode', () => {
      this.#highlight(null);
    });
    this.#sigma.on('nodeDragStart', ({ node }) => {
      this.#dragged = node;
      this.#isFramed = false;
    });
    this.#sigma.on('nodeDrag', ({ node }) => {
      const { x, y } = this.#graph.getNodeAttributes(node);
      this.#send({ type: 'hold', node: this.#indexes.get(node) ?? -1, x, y });
    });
    this.#sigma.on('nodeDragEnd', ({ node }) => {
      this.#dragged = null;
      this.#send({ type: 'release', node: this.#indexes.get(node) ?? -1 });
    });
  }

  show(shown: ShownGraph, forces: Forces): void {
    const graph = this.#graph;
    const paths = shown.nodes.map(({ path }) => path);
    const links = JSON.stringify(shown.links);
    const isSame =
      links === this.#links &&
      paths.length === this.#paths.length &&
      paths.every((path, index) => path === this.#paths[index]);

    let added = 0;
    if (!isSame) {
      this.#highlight(null);
      const wanted = new Set(paths);
      for (const path of graph.nodes()) if (!wanted.has(path)) graph.dropNode(path);
      const placed = this.#placeNew(shown);
      added = placed.size;
      for (const node of shown.nodes) {
        const position = placed.get(node.path);
        if (position) graph.addNode(node.path, { ...position, ...this.#attributesOf(node, shown) });
      }
      graph.clearEdges();
      for (const [a, b] of shown.links) graph.addEdge(paths[a], paths[b]);
    }
    for (const node of shown.nodes) {
      graph.mergeNodeAttributes(node.path, this.#attributesOf(node, shown));
    }
    this.#paths = paths;
    this.#indexes = new Map(paths.map((path, index) => [path, index]));
    this.#links = links;
    if (isSame) return;
    this.#linkOpacity = linkOpacityOf(shown.links.length);
    this.#sigma.setStyles(this.#styles());

    this.#pending = null;
    if (this.#isFramed) this.#fitBox();
    const positions = new Float32Array(paths.length * 2);
    paths.forEach((path, index) => {
      const { x, y } = graph.getNodeAttributes(path);
      positions.set([x, y], index * 2);
    });
    const isMostlyNew = added > paths.length / 2;
    const isRestored = added === 0 || [...paths].every((path) => this.#memory.has(path));
    this.#send({
      ...{ type: 'graph', positions, links: shown.links, forces },
      heat: isRestored && this.#memory.size > 0 ? 0.02 : isMostlyNew ? 1 : SMALL_HEAT,
    });
    this.#memory = new Map();
  }

  setForces(forces: Forces): void {
    this.#send({ type: 'forces', forces });
  }

  /** Vuelve a encuadrar el grafo entero. */
  fit(): void {
    this.#isFramed = true;
    this.#fitBox();
    void this.#sigma.getCamera().reset({ duration: 200 });
  }

  zoom(isIn: boolean): void {
    const camera = this.#sigma.getCamera();
    void (isIn ? camera.zoomIn({ duration: 150 }) : camera.zoomOut({ duration: 150 }));
  }

  /** Suelta los recursos y devuelve lo que hace falta para volver a mostrarlo igual. */
  destroy(): GraphMemory {
    const positions = new Map<string, Position>();
    this.#graph.forEachNode((path, { x, y }) => positions.set(path, { x, y }));
    const camera = this.#isFramed ? null : this.#sigma.getCamera().getState();
    cancelAnimationFrame(this.#frame);
    this.#dark.removeEventListener('change', this.#restyle);
    this.#worker.terminate();
    this.#sigma.kill();
    return { positions, camera };
  }

  #send(request: ForcesRequest): void {
    this.#worker.postMessage(request);
  }

  #attributesOf(node: ShownNode, { center, nodes }: ShownGraph): Omit<NodeAttributes, 'x' | 'y'> {
    return {
      size: Math.min(16, 3 + Math.sqrt(node.degree) * 1.3) * scaleOf(nodes.length),
      label: node.label,
      group: node.color,
      isNote: node.isNote,
      isCenter: node.path === center,
    };
  }

  /** Lo nuevo aparece junto a algo que ya esté colocado y con lo que se enlace; si no, en espiral. */
  #placeNew({ nodes, links }: ShownGraph): Map<string, Position> {
    const positions = nodes.map(({ path }): Position | undefined =>
      this.#graph.hasNode(path) ? this.#graph.getNodeAttributes(path) : this.#memory.get(path),
    );
    const anchors = new Map<number, Position>();
    for (const [a, b] of links) {
      const [from, to] = [positions[a], positions[b]];
      if (from && !to) anchors.set(b, from);
      if (to && !from) anchors.set(a, to);
    }
    const placed = new Map<string, Position>();
    nodes.forEach(({ path }, index) => {
      if (this.#graph.hasNode(path)) return;
      const anchor = anchors.get(index);
      const radius = anchor ? 15 : 12 * Math.sqrt(index);
      placed.set(
        path,
        positions[index] ?? {
          x: (anchor?.x ?? 0) + radius * Math.cos(index * GOLDEN_ANGLE),
          y: (anchor?.y ?? 0) + radius * Math.sin(index * GOLDEN_ANGLE),
        },
      );
    });
    return placed;
  }

  readonly #applyPositions = (): void => {
    this.#frame = 0;
    const positions = this.#pending;
    this.#pending = null;
    // Unas posiciones calculadas para el grafo anterior no valen.
    if (positions?.length !== this.#paths.length * 2) return;
    this.#graph.updateEachNodeAttributes(
      (path, attributes) => {
        const index = this.#indexes.get(path);
        if (index === undefined || path === this.#dragged) return attributes;
        attributes.x = positions[index * 2] ?? 0;
        attributes.y = positions[index * 2 + 1] ?? 0;
        return attributes;
      },
      { attributes: ['x', 'y'] },
    );
    if (this.#isFramed) this.#fitBox();
  };

  #fitBox(): void {
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    this.#graph.forEachNode((_path, { x, y }) => {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    });
    if (left > right) [left, right, top, bottom] = [0, 0, 0, 0];
    const widen = (from: number, to: number): [number, number] => {
      const missing = Math.max(0, MIN_EXTENT - (to - from)) / 2;
      return [from - missing, to + missing];
    };
    this.#sigma.setCustomBBox({ x: widen(left, right), y: widen(top, bottom) });
  }

  /** Resalta una nota y sus vecinas. */
  #highlight(node: string | null): void {
    if (this.#dragged !== null || node === this.#hovered) return;
    const mark = (center: string, isHighlighted: boolean): void => {
      if (!this.#graph.hasNode(center)) return;
      this.#sigma.setNodesState([center, ...this.#graph.neighbors(center)], { isHighlighted });
      this.#sigma.setEdgesState(this.#graph.edges(center), { isHighlighted });
    };
    if (this.#hovered !== null) mark(this.#hovered, false);
    if (node !== null) mark(node, true);
    this.#hovered = node;
  }

  readonly #restyle = (): void => {
    this.#colors = readColors();
    this.#sigma.setStyles(this.#styles());
  };

  #styles(): Parameters<Sigma<NodeAttributes>['setStyles']>[0] {
    const colors = this.#colors;
    const linkOpacity = this.#linkOpacity;
    return {
      nodes: {
        x: { attribute: 'x' },
        y: { attribute: 'y' },
        size: { attribute: 'size' },
        label: { attribute: 'label' },
        color: ({ group, isNote, isCenter }) =>
          isCenter ? colors.center : (group ?? (isNote ? colors.note : colors.attachment)),
        opacity: (_node, { isHighlighted }, { hasHighlighted }) =>
          hasHighlighted && !isHighlighted ? 0.15 : 1,
        depth: { whenState: 'isHighlighted', then: 'topNodes', else: 'nodes' },
        cursor: 'pointer',
        labelColor: colors.label,
        labelFont: colors.font,
        labelSize: 12,
        labelVisibility: ({ isCenter }, { isHovered, isHighlighted }, { hasHighlighted }) => {
          if (isHovered || isCenter) return 'visible';
          return hasHighlighted && !isHighlighted ? 'hidden' : 'auto';
        },
        backdropVisibility: { whenState: 'isHovered', then: 'visible', else: 'hidden' },
        backdropColor: colors.raised,
        backdropShadowColor: 'rgba(0, 0, 0, 0.3)',
        backdropShadowBlur: 6,
        backdropPadding: 4,
      },
      edges: {
        size: 1,
        color: { whenState: 'isHighlighted', then: colors.center, else: colors.note },
        opacity: (_edge, { isHighlighted }, { hasHighlighted }) =>
          isHighlighted ? 1 : hasHighlighted ? linkOpacity / 3 : linkOpacity,
        depth: { whenState: 'isHighlighted', then: 'topEdges', else: 'edges' },
      },
    };
  }
}
