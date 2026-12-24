/** Notas enormes: se interpretan en un worker y se pintan por tramos, sin parar la ventana. */
import {
  memo,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { renderMarkdown, type HastRoot, type RenderLabels } from './render';
import type { RenderReply, RenderRequest } from './render.worker';
import { sliceUpTo, slicesOf } from './slices';

/** A partir de aquí, interpretar la nota se nota. */
export const LARGE_TEXT = 100_000;

let worker: Worker | null = null;
let lastRequest = 0;
const waiting = new Map<number, (tree: HastRoot | null) => void>();

function start(): Worker {
  const created = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
  created.onmessage = ({ data: { id, tree } }: MessageEvent<RenderReply>) => {
    waiting.get(id)?.(tree);
    waiting.delete(id);
  };
  created.onerror = (event) => {
    console.error('[render]', event.message);
    created.terminate();
    if (worker === created) worker = null;
    for (const resolve of waiting.values()) resolve(null);
    waiting.clear();
  };
  return created;
}

/** Si el worker falla, se interpreta aquí: más vale esperar que no ver la nota. */
export async function renderAside(text: string, labels: RenderLabels): Promise<HastRoot> {
  worker ??= start();
  const id = ++lastRequest;
  const tree = await new Promise<HastRoot | null>((resolve) => {
    waiting.set(id, resolve);
    worker?.postMessage({ id, text, labels } satisfies RenderRequest);
  });
  return tree ?? renderMarkdown(text, labels);
}

interface Props {
  tree: HastRoot;
  toReact: (tree: HastRoot) => ReactNode;
  /** El primer tramo llega al menos hasta aquí. */
  firstLine: number;
  /** Cada vez que hay más nota a la vista. */
  onGrow: (() => void) | undefined;
}

export function LargeContent({ tree, toReact, firstLine, onGrow }: Props) {
  const slices = useMemo(() => slicesOf(tree), [tree]);
  const [count, setCount] = useState(() => sliceUpTo(slices, firstLine));
  const isPartial = count < slices.length;

  useEffect(() => {
    if (!isPartial) return;
    // Entre tramo y tramo, la ventana atiende lo demás.
    const timer = setTimeout(() => {
      startTransition(() => {
        setCount(count + 1);
      });
    });
    return () => {
      clearTimeout(timer);
    };
  }, [count, isPartial]);

  useLayoutEffect(() => {
    onGrow?.();
  }, [count, tree, onGrow]);

  return (
    <div className="markdown large" aria-busy={isPartial}>
      {slices.slice(0, count).map((slice, index) => (
        <Slice key={index} tree={slice} toReact={toReact} />
      ))}
    </div>
  );
}

const Slice = memo(function Slice({ tree, toReact }: Pick<Props, 'tree' | 'toReact'>) {
  return toReact(tree);
});
