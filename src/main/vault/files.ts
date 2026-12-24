import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  access,
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { errnoOf, GrafoError } from '../../shared/errors';
import {
  baseNameOf,
  foldCase,
  isInside,
  isValidName,
  joinPath,
  DOCUMENT_EXTENSION,
  noteNameOf,
  parentOf,
} from '../../shared/paths';
import type { EntryKind, NoteContent, SaveResult } from '../../shared/types';

/**
 * Convierte una ruta relativa en absoluta. Rechaza las que salen de la bóveda, también a través
 * de un enlace simbólico, y las de elementos ocultos, que Grafo no muestra.
 */
export async function resolveEntry(root: string, path: string): Promise<string> {
  const segments = path.split('/');
  if (
    segments.some((segment) => segment === '' || segment.startsWith('.')) ||
    (sep === '\\' && /[\\:]/.test(path))
  ) {
    throw new GrafoError('invalid-request');
  }
  const absolute = join(root, ...segments);
  try {
    const [realRoot, realParent] = await Promise.all([realpath(root), realpath(dirname(absolute))]);
    const fromRoot = relative(realRoot, realParent);
    if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
      throw new GrafoError('invalid-request');
    }
  } catch (error) {
    throw toEntryError(error);
  }
  return absolute;
}

const extensionOf = (path: string): string => DOCUMENT_EXTENSION.exec(path)?.[0] ?? '';

/** También un canvas: los dos se leen y se guardan igual. */
async function resolveNote(root: string, path: string): Promise<string> {
  if (!DOCUMENT_EXTENSION.test(path)) throw new GrafoError('invalid-request');
  return resolveEntry(root, path);
}

export async function readNote(root: string, path: string): Promise<NoteContent> {
  const file = await resolveNote(root, path);
  const bytes = await readRegularFile(file);
  if (bytes === null) throw new GrafoError('entry-not-found');
  return decode(bytes);
}

/** Guarda solo si el disco sigue como lo dejó la última lectura o escritura (`expected`). */
export async function saveNote(
  root: string,
  path: string,
  text: string,
  expected: string | null,
  /** Recibe lo que hay en el disco justo antes de sustituirlo. */
  onReplace?: (previous: string) => Promise<void>,
): Promise<SaveResult> {
  let file: string;
  try {
    file = await resolveNote(root, path);
  } catch (error) {
    // Se ha borrado la carpeta entera. Si se pide recrear la nota, se recrea también la carpeta.
    if (!(error instanceof GrafoError) || error.code !== 'entry-not-found') throw error;
    if (expected !== null) return { status: 'conflict', disk: null };
    await createMissingFolders(root, parentOf(path));
    file = await resolveNote(root, path);
  }

  const bytes = Buffer.from(text, 'utf8');
  const version = versionOf(bytes);
  const current = await readRegularFile(file);
  const currentVersion = current === null ? null : versionOf(current);
  if (currentVersion === version) return { status: 'saved', version };
  if (currentVersion !== expected) {
    return { status: 'conflict', disk: current === null ? null : decode(current) };
  }

  try {
    if (current === null) await writeFile(file, bytes, { flag: 'wx' });
    else {
      await onReplace?.(current.toString('utf8'));
      await replaceFile(file, bytes);
    }
  } catch (error) {
    throw toEntryError(error);
  }
  return { status: 'saved', version };
}

export async function saveCopy(
  root: string,
  path: string,
  text: string,
  suffix: string,
): Promise<string> {
  await resolveNote(root, path);
  const name = `${noteNameOf(path)} (${suffix})`;
  return createWithFreeName(root, parentOf(path), name, extensionOf(path), (file) =>
    writeFile(file, text, { encoding: 'utf8', flag: 'wx' }),
  );
}

/** Guarda un adjunto con un nombre libre dentro de `folder`, que se crea si hace falta. */
export async function saveAttachment(
  root: string,
  folder: string,
  name: string,
  extension: string,
  bytes: Uint8Array,
): Promise<string> {
  await createMissingFolders(root, folder);
  return createWithFreeName(root, folder, name, extension, (file) =>
    writeFile(file, bytes, { flag: 'wx' }),
  );
}

export async function readAttachment(root: string, path: string): Promise<Buffer> {
  const bytes = await readRegularFile(await resolveEntry(root, path));
  if (bytes === null) throw new GrafoError('entry-not-found');
  return bytes;
}

export function createEntry(
  root: string,
  kind: EntryKind,
  folder: string,
  name: string,
): Promise<string> {
  if (kind === 'folder') return createWithFreeName(root, folder, name, '', (file) => mkdir(file));
  const [extension, text] = kind === 'note' ? ['.md', ''] : ['.canvas', '{}'];
  return createWithFreeName(root, folder, name, extension, (file) =>
    writeFile(file, text, { flag: 'wx' }),
  );
}

/** Ruta que tendrá el elemento con el nombre nuevo. */
export async function renamedPath(root: string, path: string, name: string): Promise<string> {
  if (!isValidName(name)) throw new GrafoError('invalid-name');
  const source = await resolveEntry(root, path);
  const extension = (await isFolder(source)) ? '' : extensionOf(path);
  return joinPath(parentOf(path), name + extension);
}

/** Ruta que tendrá el elemento dentro de `folder`. */
export async function movedPath(root: string, path: string, folder: string): Promise<string> {
  if (isInside(folder, path)) throw new GrafoError('move-into-itself');
  if (folder !== '' && !(await isFolder(await resolveEntry(root, folder)))) {
    throw new GrafoError('invalid-request');
  }
  return joinPath(folder, baseNameOf(path));
}

/** Crea una nota en esa ruta exacta, con las carpetas que falten. No sobrescribe. */
export async function createNoteAt(root: string, path: string, text = ''): Promise<void> {
  if (!path.split('/').every(isValidName)) throw new GrafoError('invalid-name');
  await createMissingFolders(root, parentOf(path));
  try {
    await writeFile(await resolveNote(root, path), text, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    throw toEntryError(error);
  }
}

export async function isFolder(absolute: string): Promise<boolean> {
  try {
    return (await lstat(absolute)).isDirectory();
  } catch (error) {
    throw toEntryError(error);
  }
}

/** Cambia la ruta de un elemento sin sobrescribir nada. No toca los enlaces. */
export async function relocateEntry(root: string, from: string, to: string): Promise<void> {
  if (from === to) return;
  const [source, target] = await Promise.all([resolveEntry(root, from), resolveEntry(root, to)]);
  try {
    // `rename` sobrescribe en macOS y Linux: hay que comprobar antes que el destino esté libre.
    const occupant = await lstat(target, { bigint: true }).catch((error: unknown) => {
      if (errnoOf(error) === 'ENOENT') return null;
      throw error;
    });
    if (occupant !== null) {
      const own = await lstat(source, { bigint: true });
      const isSameEntry =
        occupant.ino === own.ino && occupant.dev === own.dev && foldCase(from) === foldCase(to);
      // Cambiar solo mayúsculas en un disco que no las distingue: el destino es el propio origen.
      if (!isSameEntry) throw new GrafoError('entry-already-exists');
    }
    await rename(source, target);
  } catch (error) {
    throw toEntryError(error);
  }
}

async function createWithFreeName(
  root: string,
  folder: string,
  name: string,
  extension: string,
  create: (absolute: string) => Promise<unknown>,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt === 1 ? '' : ` ${attempt}`;
    const path = joinPath(folder, `${name}${suffix}${extension}`);
    const absolute = await resolveEntry(root, path);
    try {
      await create(absolute);
      return path;
    } catch (error) {
      if (errnoOf(error) !== 'EEXIST') throw toEntryError(error);
    }
  }
}

async function createMissingFolders(root: string, folder: string): Promise<void> {
  let current = '';
  for (const segment of folder.split('/').filter(Boolean)) {
    current = joinPath(current, segment);
    const absolute = await resolveEntry(root, current);
    try {
      await mkdir(absolute);
    } catch (error) {
      if (errnoOf(error) !== 'EEXIST') throw toEntryError(error);
    }
  }
}

/** `null` si no existe. No sigue enlaces simbólicos: guardar los sustituiría por un archivo. */
async function readRegularFile(file: string): Promise<Buffer | null> {
  try {
    if (!(await lstat(file)).isFile()) throw new GrafoError('invalid-request');
    return await readFile(file);
  } catch (error) {
    if (errnoOf(error) === 'ENOENT') return null;
    throw toEntryError(error);
  }
}

/** Escribe en un temporal oculto y lo renombra: un corte a medias no deja la nota truncada. */
async function replaceFile(file: string, bytes: Buffer): Promise<void> {
  // Renombrar encima ignoraría que el usuario ha protegido el archivo contra escritura.
  await access(file, constants.W_OK);
  const mode = (await lstat(file)).mode & 0o7777;
  const temporary = join(dirname(file), `.${randomUUID()}.grafo-tmp`);
  try {
    const handle = await open(temporary, 'wx', mode);
    try {
      await handle.writeFile(bytes);
      await handle.chmod(mode);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function versionOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function decode(bytes: Buffer): NoteContent {
  try {
    // `ignoreBOM` conserva la marca inicial para no cambiar el archivo al guardarlo.
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, version: versionOf(bytes) };
  } catch (error) {
    throw new GrafoError('note-not-text', { cause: error });
  }
}

function toEntryError(error: unknown): unknown {
  if (error instanceof GrafoError) return error;
  switch (errnoOf(error)) {
    case 'ENOENT':
    case 'ENOTDIR':
      return new GrafoError('entry-not-found', { cause: error });
    case 'EEXIST':
    case 'ENOTEMPTY':
      return new GrafoError('entry-already-exists', { cause: error });
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
    case 'EBUSY':
      return new GrafoError('entry-not-permitted', { cause: error });
    case 'ENAMETOOLONG':
    case 'EINVAL':
      return new GrafoError('invalid-name', { cause: error });
    case 'ENOSPC':
    case 'EDQUOT':
      return new GrafoError('disk-full', { cause: error });
    default:
      return error;
  }
}
