/** Destino de los enlaces que hay en pantalla. Los resuelve el índice, en main. */
import { useEffect, useSyncExternalStore } from 'react';
import type { LinkTarget } from '../../../shared/links';
import { useAppStore } from '../store';

/** `undefined` mientras no se sabe; `null` si el enlace está roto. */
type Resolved = string | null | undefined;

interface Request {
  key: string;
  source: string;
  link: LinkTarget;
}

const known = new Map<string, string | null>();
const listeners = new Set<() => void>();
let pending = new Map<string, Request>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Junta en una sola petición todos los enlaces que se pintan a la vez. */
function request(entry: Request): void {
  if (pending.size === 0) queueMicrotask(() => void resolvePending());
  pending.set(entry.key, entry);
}

async function resolvePending(): Promise<void> {
  const requests = [...pending.values()];
  pending = new Map();
  const bySource = new Map<string, Request[]>();
  for (const entry of requests) {
    bySource.set(entry.source, [...(bySource.get(entry.source) ?? []), entry]);
  }
  await Promise.all(
    [...bySource].map(async ([source, entries]) => {
      const reply = await window.grafo.invoke(
        'link:resolve',
        source,
        entries.map(({ link: { kind, target } }) => ({ kind, target })),
      );
      if (!reply.ok) return;
      entries.forEach(({ key }, index) => known.set(key, reply.value[index] ?? null));
    }),
  );
  for (const listener of listeners) listener();
}

const keyOf = (vault: string | undefined, source: string, { kind, target }: LinkTarget): string =>
  JSON.stringify([vault, source, kind, target]);

/** Para el editor, que no usa hooks. Hay que crear uno por vista y destruirlo con ella. */
export class LinkWatcher {
  /** Enlaces ya pedidos desde el último aviso del índice. */
  #requested = new Set<string>();
  readonly #stop: (() => void)[];

  /** `onChange` avisa de que `isBroken` puede dar otra respuesta. */
  constructor(onChange: () => void) {
    this.#stop = [
      subscribe(onChange),
      useAppStore.subscribe(({ indexStatus }, previous) => {
        if (indexStatus === previous.indexStatus || indexStatus?.state !== 'ready') return;
        this.#requested = new Set();
        onChange();
      }),
    ];
  }

  isBroken(source: string, link: LinkTarget): boolean {
    const key = keyOf(useAppStore.getState().vault?.path, source, link);
    if (!this.#requested.has(key)) {
      this.#requested.add(key);
      request({ key, source, link });
    }
    return known.get(key) === null;
  }

  destroy(): void {
    for (const stop of this.#stop) stop();
  }
}

export function useResolvedLink(source: string, { kind, target }: LinkTarget): Resolved {
  const vault = useAppStore((state) => state.vault?.path);
  const indexStatus = useAppStore((state) => state.indexStatus);
  // Cada vez que el índice se pone al día, un enlace puede tener otro destino.
  const revision = indexStatus?.state === 'ready' ? indexStatus : null;
  const key = keyOf(vault, source, { kind, target });

  useEffect(() => {
    request({ key, source, link: { kind, target } });
  }, [key, source, kind, target, revision]);

  return useSyncExternalStore(subscribe, () => known.get(key));
}
