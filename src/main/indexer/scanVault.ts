import { lstatSync, readdirSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { errnoOf } from '../../shared/errors';
import { joinPath, NOTE_EXTENSION } from '../../shared/paths';

/** Lo que cambia cuando cambia el archivo. `ctime` delata los cambios que conservan `mtime`. */
export interface FileStamp {
  size: number;
  mtime: number;
  ctime: number;
}

export interface ScannedFile extends FileStamp {
  isNote: boolean;
}

/** Todos los archivos visibles, también los adjuntos. Omite lo mismo que `listNotes`. */
export function scanVault(root: string): Map<string, ScannedFile> {
  const files = new Map<string, ScannedFile>();
  const readFolder = (folder: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(join(root, folder), { withFileTypes: true });
    } catch (error) {
      // Si no se puede leer la bóveda entera no hay que darla por vacía.
      if (folder === '') throw error;
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = joinPath(folder, entry.name);
      if (entry.isDirectory()) readFolder(path);
      else if (entry.isFile()) {
        const stamp = stampOf(join(root, path));
        if (stamp) files.set(path, { ...stamp, isNote: NOTE_EXTENSION.test(path) });
      }
    }
  };
  readFolder('');
  return files;
}

/** `null` si no existe o no es un archivo normal. */
export function stampOf(absolute: string): FileStamp | null {
  try {
    const stats = lstatSync(absolute);
    if (!stats.isFile()) return null;
    return { size: stats.size, mtime: stats.mtimeMs, ctime: stats.ctimeMs };
  } catch (error) {
    if (errnoOf(error) === 'ENOENT' || errnoOf(error) === 'ENOTDIR') return null;
    throw error;
  }
}
