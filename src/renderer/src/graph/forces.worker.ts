/** Simulación de fuerzas. Con miles de notas, cada paso tarda más de lo que dura un fotograma. */
import {
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { Forces } from '../../../shared/graph';
import type { ForcesReply, ForcesRequest } from './forces';

/** Un grafo pequeño se movería demasiado deprisa para seguirlo con la vista. */
const STEP_MS = 16;
const DRAG_HEAT = 0.3;

type Link = SimulationLinkDatum<SimulationNodeDatum>;

let nodes: SimulationNodeDatum[] = [];
let degrees: number[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

const charge = forceManyBody();
const attraction = forceLink<SimulationNodeDatum, Link>();
const toCenterX = forceX();
const toCenterY = forceY();
const simulation = forceSimulation(nodes)
  .force('charge', charge)
  .force('links', attraction)
  .force('x', toCenterX)
  .force('y', toCenterY)
  .stop();

function apply(forces: Forces): void {
  charge.strength(-forces.repulsion);
  attraction.distance(forces.distance).strength(({ source, target }) => {
    // Como hace d3 por defecto: una nota con muchos enlaces no debe arrastrarlas a todas.
    const from = degrees[(source as SimulationNodeDatum).index ?? 0] ?? 1;
    const to = degrees[(target as SimulationNodeDatum).index ?? 0] ?? 1;
    return forces.links / Math.max(1, Math.min(from, to));
  });
  toCenterX.strength(forces.center);
  toCenterY.strength(forces.center);
}

function step(): void {
  timer = undefined;
  const started = performance.now();
  simulation.tick();
  const positions: ForcesReply = new Float32Array(nodes.length * 2);
  nodes.forEach(({ x = 0, y = 0 }, index) => {
    positions[index * 2] = x;
    positions[index * 2 + 1] = y;
  });
  self.postMessage(positions, { transfer: [positions.buffer] });
  if (simulation.alpha() < simulation.alphaMin()) return;
  timer = setTimeout(step, Math.max(0, STEP_MS - (performance.now() - started)));
}

function heatTo(heat: number): void {
  simulation.alpha(Math.max(simulation.alpha(), heat));
  timer ??= setTimeout(step, 0);
}

self.onmessage = ({ data }: MessageEvent<ForcesRequest>): void => {
  switch (data.type) {
    case 'graph': {
      const { positions, links, forces, heat } = data;
      nodes = Array.from({ length: positions.length / 2 }, (_node, index) => ({
        x: positions[index * 2] ?? 0,
        y: positions[index * 2 + 1] ?? 0,
      }));
      degrees = nodes.map(() => 0);
      for (const index of links.flat()) degrees[index] = (degrees[index] ?? 0) + 1;
      attraction.links([]);
      simulation.nodes(nodes);
      attraction.links(links.map(([source, target]) => ({ source, target })));
      apply(forces);
      simulation.alphaTarget(0).alpha(heat);
      if (nodes.length > 0) heatTo(heat);
      break;
    }
    case 'forces':
      apply(data.forces);
      if (nodes.length > 0) heatTo(DRAG_HEAT);
      break;
    case 'hold': {
      const node = nodes[data.node];
      if (!node) return;
      node.fx = data.x;
      node.fy = data.y;
      simulation.alphaTarget(DRAG_HEAT);
      heatTo(DRAG_HEAT);
      break;
    }
    case 'release': {
      const node = nodes[data.node];
      if (node) {
        node.fx = null;
        node.fy = null;
      }
      simulation.alphaTarget(0);
      break;
    }
  }
};
