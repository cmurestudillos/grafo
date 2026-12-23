import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { errnoOf, GrafoError } from '../../shared/errors';
import type { NoteFile, NoteListing } from '../../shared/types';

const NOTE_EXTENSION = /\.md$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Lista las notas de una bóveda. Omite los elementos ocultos (`.git`, `.grafo`...) y no sigue
 * enlaces simbólicos, que podrían formar ciclos o salir de la bóveda.
 */
export async function listNotes(root: string): Promise<NoteListing> {
  const notes: NoteFile[] = [];
  const unreadableFolders: string[] = [];

  const readFolder = async (folder: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch (error) {
      if (folder === '') throw toVaultError(error);
      unreadableFolders.push(folder);
      return;
    }

    const subfolders: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        subfolders.push(path);
      } else if (entry.isFile() && NOTE_EXTENSION.test(entry.name)) {
        notes.push({ path, name: entry.name.replace(NOTE_EXTENSION, ''), folder });
      }
    }
    await Promise.all(subfolders.map(readFolder));
  };

  await readFolder('');
  notes.sort((a, b) => collator.compare(a.path, b.path));
  unreadableFolders.sort((a, b) => collator.compare(a, b));
  return { notes, unreadableFolders };
}

function toVaultError(error: unknown): GrafoError {
  switch (errnoOf(error)) {
    case 'ENOENT':
    case 'ENOTDIR':
      return new GrafoError('vault-not-found', { cause: error });
    case 'EACCES':
    case 'EPERM':
      return new GrafoError('vault-not-readable', { cause: error });
    default:
      return new GrafoError('unexpected', { cause: error });
  }
}
