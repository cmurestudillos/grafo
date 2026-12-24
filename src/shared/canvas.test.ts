import { describe, expect, it } from 'vitest';
import {
  addEdge,
  addNodes,
  changeEdge,
  changeNode,
  duplicateNodes,
  edgesOf,
  nodesOf,
  parseCanvas,
  removeItems,
  rewriteCanvas,
  serializeCanvas,
  withContents,
  type CanvasData,
} from './canvas';

const box = { x: 0, y: 0, width: 100, height: 50 };
const LINES = `{
\t"nodes":[
\t\t{"id":"a","type":"text","text":"uno","x":0,"y":0,"width":100,"height":50,"propio":{"z":1}},
\t\t{"id":"g","type":"group","x":-10,"y":-10,"width":200,"height":200,"background":"f.png"},
\t\t{"sin":"id"},
\t\t{"id":"r","type":"raro","x":500,"y":0,"width":10,"height":10}
\t],
\t"edges":[
\t\t{"id":"e","fromNode":"a","toNode":"r","fromSide":"right","estilo":"x"},
\t\t{"id":"suelta","fromNode":"a","toNode":"nadie"}
\t],
\t"metadata":{"version":"1.0"}
}`;

const dataOf = (text: string): CanvasData => {
  const canvas = parseCanvas(text);
  if (canvas === null) throw new Error('No es un canvas');
  return canvas.data;
};
const withChange = (text: string, change: (data: CanvasData) => CanvasData): string => {
  const canvas = parseCanvas(text);
  if (canvas === null) throw new Error('No es un canvas');
  return serializeCanvas({ ...canvas, data: change(canvas.data) });
};

describe('leer y escribir', () => {
  it.each([
    ['un elemento por línea', LINES],
    ['con tabuladores', JSON.stringify(JSON.parse(LINES), null, '\t')],
    ['con dos espacios', `${JSON.stringify(JSON.parse(LINES), null, 2)}\n`],
    ['compacto', JSON.stringify(JSON.parse(LINES))],
    ['con marca inicial y CRLF al final', `\ufeff${LINES}\r\n`],
    ['vacío', '{}'],
    ['con listas vacías', '{\n\t"nodes":[],\n\t"edges":[]\n}'],
  ])('conserva el archivo %s', (_name, text) => {
    expect(withChange(text, (data) => data)).toBe(text);
  });

  it('un archivo sin nada es un canvas vacío', () => {
    expect(nodesOf(dataOf(' \n'))).toEqual([]);
    expect(withChange('', (data) => addNodes(data, [{ id: 'a' }]))).toBe(
      '{\n\t"nodes":[\n\t\t{"id":"a"}\n\t]\n}',
    );
  });

  it.each(['{"nodes": [', '[]', '"a"', 'null', '{"nodes": {}}', '{"edges": "x"}'])(
    'rechaza %j',
    (text) => {
      expect(parseCanvas(text)).toBeNull();
    },
  );

  it('muestra lo que entiende', () => {
    const data = dataOf(LINES);
    expect(nodesOf(data).map(({ id, type }) => `${id} ${type}`)).toEqual([
      'a text',
      'g group',
      'r unknown',
    ]);
    expect(edgesOf(data)).toEqual([
      {
        ...{ id: 'e', from: 'a', to: 'r', fromSide: 'right', toSide: null },
        ...{ fromArrow: false, toArrow: true, color: null, label: '' },
      },
    ]);
  });
});

describe('cambios', () => {
  it('cambiar una tarjeta solo toca su línea', () => {
    expect(withChange(LINES, (data) => changeNode(data, 'a', { x: 7 }))).toBe(
      LINES.replace('"text":"uno","x":0', '"text":"uno","x":7'),
    );
    const painted = withChange(LINES, (data) => changeEdge(data, 'e', { color: '1' }));
    expect(painted).toBe(LINES.replace('"estilo":"x"', '"estilo":"x","color":"1"'));
    expect(withChange(painted, (data) => changeEdge(data, 'e', { color: undefined }))).toBe(LINES);
  });

  it('sin cambios devuelve lo mismo', () => {
    const data = dataOf(LINES);
    expect(changeNode(data, 'a', { x: 0 })).toBe(data);
    expect(changeNode(data, 'nadie', { x: 1 })).toBe(data);
  });

  it('con un identificador repetido solo cambia el primero', () => {
    const data = { nodes: [1, 2].map((x) => ({ id: 'a', type: 'group', ...box, x })) };
    expect(nodesOf(data)).toHaveLength(1);
    expect(changeNode(data, 'a', { x: 9 })['nodes']).toMatchObject([{ x: 9 }, { x: 2 }]);
  });

  it('borrar una tarjeta quita sus conexiones y nada más', () => {
    const text = withChange(LINES, (data) => removeItems(data, new Set(['r'])));
    expect(text).not.toContain('"id":"r"');
    expect(text).not.toContain('"id":"e"');
    for (const kept of ['{"sin":"id"}', '"id":"suelta"', '"metadata"', '"background"']) {
      expect(text).toContain(kept);
    }
    expect(removeItems({}, new Set(['r']))).toEqual({});
  });

  it('duplica con las conexiones entre lo copiado', () => {
    const { data, copies } = duplicateNodes(dataOf(LINES), new Set(['a', 'r']), 10);
    expect(copies).toHaveLength(2);
    const copy = (data['nodes'] as unknown[])[4];
    expect(copy).toMatchObject({ id: copies[0], x: 10, y: 10, propio: { z: 1 } });
    expect(edgesOf(data).at(-1)).toMatchObject({ from: copies[0], to: copies[1] });
    expect(edgesOf(data)).toHaveLength(2);
  });

  it('un grupo lleva lo que tiene dentro entero', () => {
    const nodes = nodesOf(dataOf(LINES));
    expect([...withContents(nodes, new Set(['g']))]).toEqual(['g', 'a']);
    expect([...withContents(nodes, new Set(['a']))]).toEqual(['a']);
  });

  it('un grupo se añade debajo, y una conexión, al final', () => {
    const data = addNodes(dataOf(LINES), [{ id: 'n', type: 'group', ...box }], true);
    expect(nodesOf(data)[0]?.id).toBe('n');
    const edge = { id: 'x', fromNode: 'n', toNode: 'a' };
    expect(edgesOf(addEdge(data, edge)).at(-1)?.id).toBe('x');
  });

  it('cambia rutas y textos al renombrar', () => {
    const rewrite = { path: (path: string) => path.replace('f.', 'g.'), text: () => 'dos' };
    const text = withChange(LINES, (data) => rewriteCanvas(data, rewrite));
    expect(text).toBe(LINES.replace('"uno"', '"dos"').replace('f.png', 'g.png'));
    const data = dataOf(LINES);
    const same = (value: string): string => value;
    expect(rewriteCanvas(data, { path: same, text: same })).toBe(data);
  });
});
