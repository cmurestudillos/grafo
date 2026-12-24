/** Hilo del índice: leer e interpretar miles de notas no debe parar la ventana. */
import { parentPort, workerData } from 'node:worker_threads';
import type { IndexStatus } from '../../shared/types';
import { isDamaged } from './database';
import type { IndexMessage, IndexRequest, IndexWorkerData } from './indexer';
import { VaultIndex, type SyncOptions } from './vaultIndex';

if (!parentPort) throw new Error('Este archivo solo funciona como worker');
const port = parentPort;
const { root, file } = workerData as IndexWorkerData;

let index: VaultIndex | null = null;
let changed = new Set<string>();
let scan = true;
let rebuild = false;
let closing = false;
let running = false;

const publish = (status: IndexStatus): void => {
  port.postMessage({ type: 'status', status } satisfies IndexMessage);
};
const options: SyncOptions = {
  onProgress: (done, total) => {
    publish({ state: 'indexing', done, total });
  },
  isCancelled: () => closing || rebuild,
};

async function synchronize(): Promise<void> {
  index ??= new VaultIndex(root, file);
  const paths = changed;
  const mode = rebuild ? 'rebuild' : scan ? 'scan' : 'update';
  changed = new Set();
  scan = false;
  rebuild = false;
  try {
    if (mode === 'rebuild') await index.rebuild(options);
    else if (mode === 'scan') await index.scan(paths, options);
    else await index.update(paths, options);
  } catch (error) {
    // Lo que no se ha llegado a revisar sigue pendiente para el próximo aviso.
    scan = true;
    if (!isDamaged(error) || mode === 'rebuild') throw error;
    await index.rebuild(options);
    scan = false;
  }
}

/** Atiende lo pendiente. Los avisos que llegan mientras tanto se juntan en la vuelta siguiente. */
async function run(): Promise<void> {
  if (running) return;
  running = true;
  try {
    do {
      await synchronize();
    } while (!closing && (rebuild || scan || changed.size > 0));
    if (!closing && index) publish({ state: 'ready', stats: index.stats() });
  } catch (error) {
    console.error('[index]', error);
    publish({ state: 'failed' });
  } finally {
    running = false;
    if (closing) finish();
  }
}

function finish(): void {
  index?.close();
  index = null;
  port.close();
}

port.on('message', (request: IndexRequest) => {
  switch (request.type) {
    case 'sync':
      for (const path of request.paths) changed.add(path);
      scan ||= request.scan;
      break;
    case 'rebuild':
      rebuild = true;
      break;
    case 'resolve': {
      const { id, source, links } = request;
      let paths: (string | null)[];
      try {
        paths = index?.resolve(source, links) ?? links.map(() => null);
      } catch (error) {
        console.error('[index]', error);
        paths = links.map(() => null);
      }
      port.postMessage({ type: 'resolved', id, paths } satisfies IndexMessage);
      return;
    }
    case 'close':
      closing = true;
      if (!running) finish();
      return;
  }
  void run();
});
void run();
