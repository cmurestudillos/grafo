import { relative, sep } from 'node:path';
import { watch } from 'chokidar';
import { DOCUMENT_EXTENSION } from '../../shared/paths';

/** Agrupa las ráfagas: sincronizar o descomprimir genera cientos de eventos seguidos. */
const DEBOUNCE_MS = 100;

export interface VaultChanges {
  /** Se han creado, movido o borrado notas, canvas o carpetas. */
  structure: boolean;
  /** Notas y canvas. */
  changedNotes: string[];
  /** Han aparecido o desaparecido otros archivos. */
  attachments: boolean;
}

export interface VaultWatcher {
  ready: Promise<void>;
  close: () => Promise<void>;
}

export function watchVault(
  root: string,
  onChange: (changes: VaultChanges) => void,
  onError: (error: unknown) => void,
): VaultWatcher {
  const toPath = (absolute: string): string => relative(root, absolute).split(sep).join('/');
  const isHidden = (absolute: string): boolean =>
    toPath(absolute)
      .split('/')
      .some((segment) => segment.startsWith('.'));

  let structure = false;
  let attachments = false;
  let changedNotes = new Set<string>();
  let timer: NodeJS.Timeout | undefined;

  const watcher = watch(root, {
    ignored: isHidden,
    ignoreInitial: true,
    followSymlinks: false,
  });
  watcher.on('all', (event, absolute) => {
    const isFolderEvent = event === 'addDir' || event === 'unlinkDir';
    const path = toPath(absolute);
    if (isFolderEvent) structure = true;
    else if (DOCUMENT_EXTENSION.test(path)) {
      if (event !== 'change') structure = true;
      changedNotes.add(path);
    } else if (event !== 'change') attachments = true;
    else return;
    timer ??= setTimeout(() => {
      const changes = { structure, changedNotes: [...changedNotes], attachments };
      timer = undefined;
      structure = false;
      attachments = false;
      changedNotes = new Set();
      onChange(changes);
    }, DEBOUNCE_MS);
  });
  watcher.on('error', onError);

  return {
    ready: new Promise((resolve) => {
      watcher.on('ready', () => {
        resolve();
      });
    }),
    close: () => {
      clearTimeout(timer);
      return watcher.close();
    },
  };
}
