import { useMemo } from 'react';
import type { CanvasEdge, CanvasNode } from '../../../shared/canvas';
import type { Messages } from '../../../shared/i18n';
import { EditField, tintOf, titleOf } from './CanvasCard';
import {
  anchorOf,
  centerOf,
  curveBetween,
  sideTowards,
  type Curve,
  type Point,
  type Rect,
} from './geometry';

export interface DrawnEdge {
  edge: CanvasEdge;
  curve: Curve;
}

/** Conexión que se está dibujando, hasta el puntero. */
export interface Draft {
  from: Rect;
  side: CanvasEdge['fromSide'];
  to: Point;
}

export function useDrawnEdges(
  edges: readonly CanvasEdge[],
  rects: ReadonlyMap<string, Rect>,
): DrawnEdge[] {
  return useMemo(
    () =>
      edges.flatMap((edge) => {
        const from = rects.get(edge.from);
        const to = rects.get(edge.to);
        if (!from || !to) return [];
        const fromSide = edge.fromSide ?? sideTowards(from, centerOf(to));
        const toSide = edge.toSide ?? sideTowards(to, centerOf(from));
        const curve = curveBetween(
          { point: anchorOf(from, fromSide), side: fromSide, hasArrow: edge.fromArrow },
          { point: anchorOf(to, toSide), side: toSide, hasArrow: edge.toArrow },
        );
        return [{ edge, curve }];
      }),
    [edges, rects],
  );
}

interface Props {
  drawn: readonly DrawnEdge[];
  nodes: ReadonlyMap<string, CanvasNode>;
  selected: string | null;
  draft: Draft | null;
  messages: Messages;
}

export function CanvasEdges({ drawn, nodes, selected, draft, messages }: Props) {
  const nameOf = (id: string): string => {
    const node = nodes.get(id);
    return node ? titleOf(node, messages) : '';
  };
  return (
    <svg className="canvas-edges">
      {drawn.map(({ edge, curve }) => (
        <g
          key={edge.id}
          className={edge.id === selected ? 'edge selected' : 'edge'}
          style={tintOf(edge.color)}
          role="button"
          tabIndex={0}
          aria-label={messages.canvas.edge(nameOf(edge.from), nameOf(edge.to))}
          aria-pressed={edge.id === selected}
          data-edge={edge.id}
        >
          <path className="hit" d={curve.path} />
          <path className="line" d={curve.path} />
          {curve.arrows.map((arrow) => (
            <path key={arrow} className="arrow" d={arrow} />
          ))}
        </g>
      ))}
      {draft && <DraftEdge {...draft} />}
    </svg>
  );
}

function DraftEdge({ from, side, to }: Draft) {
  const start = side ?? sideTowards(from, to);
  const end = sideTowards({ ...to, width: 1, height: 1 }, centerOf(from));
  const { path, arrows } = curveBetween(
    { point: anchorOf(from, start), side: start, hasArrow: false },
    { point: to, side: end, hasArrow: true },
  );
  return (
    <g className="edge selected">
      <path className="line" d={path} />
      <path className="arrow" d={arrows[0]} />
    </g>
  );
}

/** Van encima de las tarjetas: si no, una conexión corta los taparía. */
export function EdgeLabels({
  drawn,
  editing,
  onEdit,
  onEditEnd,
  messages,
}: {
  drawn: readonly DrawnEdge[];
  editing: string | null;
  onEdit: (id: string, label: string) => void;
  onEditEnd: () => void;
  messages: Messages;
}) {
  return drawn.map(({ edge: { id, label, color }, curve: { middle } }) =>
    id === editing || label !== '' ? (
      <div
        key={id}
        className="edge-label"
        style={{ left: middle.x, top: middle.y, ...tintOf(color) }}
        data-edge={id}
      >
        {id === editing ? (
          <EditField
            label={messages.canvas.edgeLabel}
            value={label}
            onChange={(value) => {
              onEdit(id, value);
            }}
            onEnd={onEditEnd}
          />
        ) : (
          label
        )}
      </div>
    ) : null,
  );
}
