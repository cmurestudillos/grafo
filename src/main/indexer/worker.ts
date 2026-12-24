/** Hilo del índice: leer e interpretar miles de notas no debe parar la ventana. */
import { parentPort, workerData } from 'node:worker_threads';
import type { IndexStatus } from '../../shared/types';
import { isDamaged } from './database';
import { graphOf } from './graphQuery';
import { tagsOf } from './tagQuery';
import type { IndexMessage, IndexQuery, IndexRequest, IndexWorkerData } from './indexer';
import {
  aliasesOf,
  attachmentsOf,
  linkMention,
  linksOf,
  mentionsOf,
  partsOf,
  planMove,
  suggestLinks,
  textsOf,
} from './linkQueries';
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
/** Consultas que necesitan el índice al día. */
let waiting: IndexQuery[] = [];
/** Solo interesan las menciones de la última nota pedida. */
let mentionsQuery = 0;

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
    if (!closing && index) {
      answerWaiting(index);
      publish({ state: 'ready', stats: index.stats() });
    }
  } catch (error) {
    console.error('[index]', error);
    answerWaiting(null);
    publish({ state: 'failed' });
  } finally {
    running = false;
    if (closing) finish();
  }
}

function answerWaiting(ready: VaultIndex | null): void {
  const queries = waiting;
  waiting = [];
  for (const query of queries) void answer(query, ready);
}

async function answer(query: IndexQuery, source: VaultIndex | null): Promise<void> {
  let value: unknown = null;
  try {
    if (source) value = await evaluate(query, source);
  } catch (error) {
    console.error('[index]', error);
  }
  port.postMessage({ type: 'answer', id: query.id, value } satisfies IndexMessage);
}

function evaluate(query: IndexQuery, source: VaultIndex): unknown {
  switch (query.name) {
    case 'resolve':
      return source.resolve(...query.args);
    case 'locate': {
      const [note, link] = query.args;
      return { path: source.resolve(note, [link])[0] ?? null };
    }
    case 'linksOf':
      return linksOf(source.view(), ...query.args);
    case 'mentionsOf':
      mentionsQuery = query.id;
      return mentionsOf(source.view(), ...query.args, () => closing || mentionsQuery !== query.id);
    case 'linkMention':
      return linkMention(source.view(), ...query.args);
    case 'aliases':
      return aliasesOf(source.view());
    case 'graph':
      return graphOf(source.view());
    case 'attachments':
      return attachmentsOf(source.view());
    case 'textsOf':
      return textsOf(source.view(), ...query.args);
    case 'tags':
      return tagsOf(source.view());
    case 'suggest':
      return suggestLinks(source.view(), ...query.args);
    case 'partsOf':
      return partsOf(source.view(), ...query.args);
    case 'planMove':
      return planMove(source.view(), ...query.args);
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
    case 'query':
      if (request.name !== 'planMove' && request.name !== 'locate') {
        void answer(request, index);
        return;
      }
      waiting.push(request);
      scan = true;
      break;
    case 'close':
      closing = true;
      if (!running) finish();
      return;
  }
  void run();
});
void run();
