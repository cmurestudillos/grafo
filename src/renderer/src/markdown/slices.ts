import type { HastRoot } from './render';

const SLICE_LENGTH = 150;

/** Parte la nota en tramos de bloques seguidos. */
export function slicesOf(tree: HastRoot): HastRoot[] {
  const slices: HastRoot[] = [];
  for (let start = 0; start < tree.children.length; start += SLICE_LENGTH) {
    slices.push({ ...tree, children: tree.children.slice(start, start + SLICE_LENGTH) });
  }
  return slices;
}

const firstLineOf = ({ children }: HastRoot): number => {
  for (const child of children) {
    if (child.type === 'element' && child.properties['dataLine'] !== undefined) {
      return Number(child.properties['dataLine']);
    }
  }
  return 0;
};

/** Cuántos tramos hacen falta para ver esa línea y lo que la sigue. */
export function sliceUpTo(slices: readonly HastRoot[], line: number): number {
  const after = slices.findIndex((slice) => firstLineOf(slice) > line);
  return after === -1 ? slices.length : after + (line > 1 ? 1 : 0);
}
