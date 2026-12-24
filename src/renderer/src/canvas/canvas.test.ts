import { describe, expect, it } from 'vitest';
import { addNodes, changeNode, nodesOf, serializeCanvas } from '../../../shared/canvas';
import {
  curveBetween,
  fitView,
  resizeRect,
  sideTowards,
  toCanvas,
  zoomAt,
  type Rect,
} from './geometry';
import { CanvasHistory, historyOf } from './history';

const rect: Rect = { x: 0, y: 0, width: 200, height: 100 };

describe('geometría', () => {
  it('al acercar, el punto señalado no se mueve', () => {
    const point = { x: 130, y: 70 };
    const view = { x: 10, y: -20, zoom: 0.5 };
    const next = zoomAt(view, point, 1.7);
    expect(next.zoom).toBeCloseTo(0.85);
    expect(toCanvas(next, point).x).toBeCloseTo(toCanvas(view, point).x);
    expect(toCanvas(next, point).y).toBeCloseTo(toCanvas(view, point).y);
    expect(zoomAt(view, point, 1_000).zoom).toBe(4);
  });

  it('muestra todo centrado y sin ampliar', () => {
    const size = { width: 800, height: 600 };
    expect(fitView([rect], size)).toEqual({ x: 300, y: 250, zoom: 1 });
    expect(fitView([], size)).toEqual({ x: 400, y: 300, zoom: 1 });
    const { zoom } = fitView([{ x: -5_000, y: 0, width: 10_000, height: 10 }], size);
    expect(zoom).toBeLessThan(0.08);
  });

  it('cambia de tamaño desde cada esquina, con un mínimo', () => {
    expect(resizeRect(rect, 'bottom-right', { x: 10, y: 20 })).toEqual({
      ...{ x: 0, y: 0, width: 210, height: 120 },
    });
    expect(resizeRect(rect, 'top-left', { x: 10, y: 20 })).toEqual({
      ...{ x: 10, y: 20, width: 190, height: 80 },
    });
    expect(resizeRect(rect, 'top-left', { x: 999, y: 999 })).toEqual({
      ...{ x: 140, y: 60, width: 60, height: 40 },
    });
  });

  it('elige el lado que mira al punto', () => {
    expect(sideTowards(rect, { x: 500, y: 60 })).toBe('right');
    expect(sideTowards(rect, { x: 100, y: -300 })).toBe('top');
  });

  it('dibuja una punta por cada extremo con flecha', () => {
    const from = { point: { x: 0, y: 0 }, side: 'right', hasArrow: false } as const;
    const to = { point: { x: 100, y: 0 }, side: 'left', hasArrow: true } as const;
    const { arrows, middle, path } = curveBetween(from, to);
    expect(arrows).toHaveLength(1);
    expect(arrows[0]).toMatch(/^M100 0L/);
    expect(path).toMatch(/^M0 0C.* 89 0$/);
    expect(middle.y).toBe(0);
  });
});

describe('historial del canvas', () => {
  const source = '{"nodes":[{"id":"a","type":"text","text":"","x":0,"y":0,"width":1,"height":1}]}';
  const textOf = (history: CanvasHistory): string => {
    const { document } = history.state;
    const [node] = document ? nodesOf(document.data) : [];
    return node?.type === 'text' ? node.text : '';
  };
  const type = (history: CanvasHistory, text: string, key: string | null): boolean =>
    history.change((data) => changeNode(data, 'a', { text }), key);

  it('deshace de una vez lo escrito seguido', () => {
    const history = new CanvasHistory(source);
    type(history, 'h', 'text a');
    type(history, 'ho', 'text a');
    history.endStep();
    type(history, 'hola', 'text a');
    expect(history.undo()).toBe(true);
    expect(textOf(history)).toBe('ho');
    history.undo();
    expect([textOf(history), history.state.canUndo]).toEqual(['', false]);
    history.redo();
    expect(textOf(history)).toBe('ho');
    type(history, 'x', null);
    expect(history.redo()).toBe(false);
  });

  it('recargar lo propio no borra el historial; un cambio externo, sí', () => {
    const history = new CanvasHistory(source);
    type(history, 'x', null);
    const { document } = history.state;
    history.load(document ? serializeCanvas(document) : '');
    expect(history.state.canUndo).toBe(true);
    history.load(source);
    expect([textOf(history), history.state.canUndo]).toEqual(['', false]);
  });

  it('un archivo dañado no se puede cambiar', () => {
    const history = new CanvasHistory('{"nodes":');
    expect(history.change((data) => addNodes(data, [{ id: 'b' }]))).toBe(false);
    expect(history.state).toEqual({ document: null, canUndo: false, canRedo: false });
  });

  it('se comparte entre paneles', () => {
    expect(historyOf('k', source)).toBe(historyOf('k', source));
  });
});
