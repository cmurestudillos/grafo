/** Cálculos del canvas. Las tarjetas usan coordenadas propias, y la vista las lleva a la pantalla. */
import type { CardSide } from '../../../shared/canvas';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

/** Posición en pantalla del origen del canvas, y su escala. */
export interface View extends Point {
  zoom: number;
}

export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;
export const MIN_CARD: Size = { width: 60, height: 40 };
const FIT_MARGIN = 48;
const ARROW = 11;

const NORMALS: Record<CardSide, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export const centerOf = ({ x, y, width, height }: Rect): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

export const toCanvas = (view: View, point: Point): Point => ({
  x: (point.x - view.x) / view.zoom,
  y: (point.y - view.y) / view.zoom,
});

/** Cambia la escala sin mover lo que hay en `point`, en coordenadas de pantalla. */
export function zoomAt(view: View, point: Point, factor: number): View {
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const fixed = toCanvas(view, point);
  return { zoom, x: point.x - fixed.x * zoom, y: point.y - fixed.y * zoom };
}

export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, width, height } of rects) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Vista con todo centrado. No amplía por encima del tamaño real. */
export function fitView(rects: readonly Rect[], size: Size): View {
  const bounds = boundsOf(rects);
  if (bounds === null) return { x: size.width / 2, y: size.height / 2, zoom: 1 };
  const zoom = clamp(
    Math.min(
      (size.width - 2 * FIT_MARGIN) / Math.max(1, bounds.width),
      (size.height - 2 * FIT_MARGIN) / Math.max(1, bounds.height),
    ),
    MIN_ZOOM,
    1,
  );
  const center = centerOf(bounds);
  return { zoom, x: size.width / 2 - center.x * zoom, y: size.height / 2 - center.y * zoom };
}

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export const containsPoint = ({ x, y, width, height }: Rect, point: Point): boolean =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;

export const rectBetween = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

/** Tira de una esquina; la contraria no se mueve. */
export function resizeRect(rect: Rect, corner: Corner, delta: Point): Rect {
  const isLeft = corner.endsWith('left');
  const isTop = corner.startsWith('top');
  const width = Math.max(MIN_CARD.width, rect.width + (isLeft ? -delta.x : delta.x));
  const height = Math.max(MIN_CARD.height, rect.height + (isTop ? -delta.y : delta.y));
  return {
    x: Math.round(isLeft ? rect.x + rect.width - width : rect.x),
    y: Math.round(isTop ? rect.y + rect.height - height : rect.y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function anchorOf(rect: Rect, side: CardSide): Point {
  const center = centerOf(rect);
  const { x, y } = NORMALS[side];
  return { x: center.x + (x * rect.width) / 2, y: center.y + (y * rect.height) / 2 };
}

/** Lado del rectángulo que mira hacia un punto. */
export function sideTowards(rect: Rect, point: Point): CardSide {
  const center = centerOf(rect);
  const x = (point.x - center.x) / Math.max(1, rect.width);
  const y = (point.y - center.y) / Math.max(1, rect.height);
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'bottom' : 'top';
}

interface End {
  point: Point;
  side: CardSide;
  hasArrow: boolean;
}

export interface Curve {
  path: string;
  /** Una punta de flecha por cada extremo que la lleva. */
  arrows: string[];
  middle: Point;
}

/** Curva que sale y llega perpendicular a los lados. */
export function curveBetween(from: End, to: End): Curve {
  const reach = clamp(
    Math.hypot(to.point.x - from.point.x, to.point.y - from.point.y) / 2,
    24,
    180,
  );
  // La línea acaba en la base de la flecha: si no, asomaría por la punta.
  const along = ({ point, side }: End, distance: number): Point => ({
    x: point.x + NORMALS[side].x * distance,
    y: point.y + NORMALS[side].y * distance,
  });
  const start = along(from, from.hasArrow ? ARROW : 0);
  const end = along(to, to.hasArrow ? ARROW : 0);
  const first = along(from, reach);
  const second = along(to, reach);
  const write = ({ x, y }: Point): string => `${x} ${y}`;
  const arrowOf = (tip: End): string => {
    const base = along(tip, ARROW);
    const { x, y } = NORMALS[tip.side];
    const half = ARROW / 2;
    const corners = [
      { x: base.x - y * half, y: base.y + x * half },
      { x: base.x + y * half, y: base.y - x * half },
    ];
    return `M${[tip.point, ...corners].map(write).join('L')}Z`;
  };
  return {
    path: `M${write(start)}C${[first, second, end].map(write).join(' ')}`,
    arrows: [from, to].filter(({ hasArrow }) => hasArrow).map(arrowOf),
    middle: {
      x: (start.x + 3 * first.x + 3 * second.x + end.x) / 8,
      y: (start.y + 3 * first.y + 3 * second.y + end.y) / 8,
    },
  };
}
