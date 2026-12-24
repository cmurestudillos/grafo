/** Hilo de la búsqueda. Aparte del índice, para poder pararlo si una regex no acaba nunca. */
import { parentPort } from 'node:worker_threads';
import { openForReading } from './database';
import { searchNotes } from './search';
import type { SearchReply, SearchRequest } from './searcher';

if (!parentPort) throw new Error('Este archivo solo funciona como worker');
const port = parentPort;

port.on('message', ({ file, text }: SearchRequest) => {
  let reply: SearchReply = null;
  try {
    // Una conexión por búsqueda: abierta, impediría regenerar el índice en Windows.
    const database = openForReading(file);
    try {
      reply = database && searchNotes(database, text);
    } finally {
      database?.close();
    }
  } catch (error) {
    console.error('[search]', error);
  }
  port.postMessage(reply);
});
