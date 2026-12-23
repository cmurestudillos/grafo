import { create } from 'zustand';
import type { ErrorCode } from '../../shared/errors';
import type { IpcArgs, IpcChannel, IpcResult } from '../../shared/ipc';
import { isInside, noteNameOf, parentOf, relocatePath } from '../../shared/paths';
import type {
  AppSettings,
  EntryChange,
  EntryKind,
  IndexStatus,
  Language,
  NoteListing,
  OpenedVault,
} from '../../shared/types';
import { NoteSession, type ConflictChoice, type NoteState } from './noteSession';

/** Aviso informativo, que no es un error. */
export interface Notice {
  kind: 'links-not-updated' | 'copy-saved';
  name: string;
}

interface AppState {
  /** `null` hasta que main responde con las preferencias. */
  settings: AppSettings | null;
  vault: OpenedVault | null;
  /** `null` hasta el primer aviso del índice. */
  indexStatus: IndexStatus | null;
  busy: boolean;
  error: ErrorCode | null;
  notice: Notice | null;
  /** Nota abierta en el editor. */
  note: NoteState | null;
  /** Identifica cada apertura: renombrar cambia la ruta, pero no debe reiniciar el editor. */
  noteId: number;
  expanded: ReadonlySet<string>;
  /** Elemento cuyo nombre se está editando. `isNew` si se acaba de crear. */
  renaming: { path: string; isNew: boolean } | null;
  loadSettings: () => Promise<void>;
  setLanguage: (language: Language) => Promise<void>;
  pickVault: () => Promise<void>;
  createVault: () => Promise<void>;
  openRecent: (path: string) => Promise<void>;
  forgetRecent: (path: string) => Promise<void>;
  closeVault: () => Promise<void>;
  rebuildIndex: () => Promise<void>;
  openNote: (path: string) => Promise<void>;
  editNote: (snapshot: () => string) => void;
  retrySave: () => Promise<void>;
  discardChanges: () => Promise<void>;
  resolveConflict: (choice: ConflictChoice) => Promise<void>;
  toggleFolder: (path: string) => void;
  createEntry: (kind: EntryKind, folder: string) => Promise<void>;
  startRenaming: (path: string) => void;
  cancelRenaming: () => void;
  renameEntry: (path: string, name: string) => Promise<void>;
  moveEntry: (path: string, folder: string) => Promise<void>;
  trashEntry: (path: string) => Promise<void>;
  /** Escucha los avisos de main. Devuelve la función que deja de hacerlo. */
  connect: () => () => void;
  dismissError: () => void;
  dismissNotice: () => void;
}

export const useAppStore = create<AppState>()((set, get) => {
  let session: NoteSession | null = null;
  /** Distingue la última nota pedida cuando se abren varias seguidas. */
  let openRequest = 0;

  async function call<C extends IpcChannel>(
    channel: C,
    ...args: IpcArgs<C>
  ): Promise<IpcResult<C> | undefined> {
    const reply = await window.grafo.invoke(channel, ...args);
    if (reply.ok) return reply.value;
    set({ error: reply.code });
    return undefined;
  }

  async function open(request: () => Promise<OpenedVault | null | undefined>): Promise<void> {
    set({ busy: true, error: null });
    const vault = await request();
    if (vault) set({ vault });
    // Abrir una bóveda cambia la lista de recientes.
    const settings = await call('settings:get');
    set({ busy: false, ...(settings && { settings }) });
  }

  function applyListing(listing: NoteListing): void {
    const { vault } = get();
    if (vault) set({ vault: { ...vault, ...listing } });
  }

  function expand(folder: string): void {
    const expanded = new Set(get().expanded);
    for (let path = folder; path !== ''; path = parentOf(path)) expanded.add(path);
    set({ expanded });
  }

  /** Cambia la ruta de un elemento y la de todo lo que cuelga de él, incluida la nota abierta. */
  async function relocate(
    from: string,
    request: () => Promise<EntryChange | undefined>,
  ): Promise<boolean> {
    let moved = false;
    const run = async (): Promise<string | null> => {
      const change = await request();
      if (!change) return null;
      moved = change.path !== from;
      applyListing(change.listing);
      set((state) => ({
        expanded: new Set([...state.expanded].map((path) => relocatePath(path, from, change.path))),
      }));
      return change.path;
    };

    const current = session;
    if (current && isInside(current.state.path, from)) {
      await current.relocate(async () => {
        const to = await run();
        return to === null ? null : relocatePath(current.state.path, from, to);
      });
    } else {
      await run();
    }
    return moved;
  }

  return {
    settings: null,
    vault: null,
    indexStatus: null,
    busy: false,
    error: null,
    notice: null,
    note: null,
    noteId: 0,
    expanded: new Set(),
    renaming: null,
    loadSettings: async () => {
      const settings = await call('settings:get');
      if (settings) set({ settings });
    },
    setLanguage: async (language) => {
      const settings = await call('settings:set-language', language);
      if (settings) set({ settings });
    },
    pickVault: () => open(() => call('vault:pick')),
    createVault: () => open(() => call('vault:create')),
    openRecent: (path) => open(() => call('vault:open-recent', path)),
    forgetRecent: async (path) => {
      const settings = await call('vault:forget-recent', path);
      if (settings) set({ settings });
    },
    closeVault: async () => {
      if (session && !(await session.flush())) return;
      session?.close();
      session = null;
      openRequest++;
      await call('vault:close');
      set({
        vault: null,
        indexStatus: null,
        error: null,
        notice: null,
        note: null,
        expanded: new Set(),
        renaming: null,
      });
    },
    rebuildIndex: async () => {
      await call('index:rebuild');
    },
    openNote: async (path) => {
      if (session?.state.path === path) return;
      const request = ++openRequest;
      const content = await call('note:read', path);
      if (!content || request !== openRequest) return;
      // Si no se puede guardar, la nota anterior sigue abierta con su aviso.
      if (session && !(await session.flush())) return;
      if (request !== openRequest) return;
      session?.close();
      const opened: NoteSession = new NoteSession(
        path,
        content,
        {
          read: (target) => window.grafo.invoke('note:read', target),
          save: (target, text, expected) =>
            window.grafo.invoke('note:save', target, text, expected),
          saveCopy: (target, text) => window.grafo.invoke('note:save-copy', target, text),
        },
        {
          onChange: (note) => {
            if (session === opened) set({ note });
          },
          onError: (error) => {
            set({ error });
          },
          onGone: () => {
            if (session !== opened) return;
            session = null;
            set({ note: null });
          },
          onCopySaved: (copy) => {
            set({ notice: { kind: 'copy-saved', name: noteNameOf(copy) } });
          },
        },
      );
      session = opened;
      set({ note: opened.state, noteId: request });
    },
    editNote: (snapshot) => {
      session?.edit(snapshot);
    },
    retrySave: async () => {
      await session?.flush();
    },
    discardChanges: async () => {
      await session?.discard();
    },
    resolveConflict: async (choice) => {
      await session?.resolve(choice);
    },
    toggleFolder: (path) => {
      const expanded = new Set(get().expanded);
      if (!expanded.delete(path)) expanded.add(path);
      set({ expanded });
    },
    createEntry: async (kind, folder) => {
      const change = await call('entry:create', kind, folder);
      if (!change) return;
      applyListing(change.listing);
      expand(folder);
      set({ renaming: { path: change.path, isNew: true } });
      if (kind === 'note') await get().openNote(change.path);
    },
    startRenaming: (path) => {
      set({ renaming: { path, isNew: false } });
    },
    cancelRenaming: () => {
      set({ renaming: null });
    },
    renameEntry: async (path, name) => {
      const isNew = get().renaming?.isNew ?? false;
      set({ renaming: null });
      const moved = await relocate(path, () => call('entry:rename', path, name));
      // A una nota recién creada todavía no la enlaza nadie.
      if (moved && !isNew) set({ notice: { kind: 'links-not-updated', name: noteNameOf(path) } });
    },
    moveEntry: async (path, folder) => {
      if (parentOf(path) === folder) return;
      const moved = await relocate(path, () => call('entry:move', path, folder));
      if (!moved) return;
      expand(folder);
      set({ notice: { kind: 'links-not-updated', name: noteNameOf(path) } });
    },
    trashEntry: async (path) => {
      const affected = session && isInside(session.state.path, path) ? session : null;
      if (affected && !(await affected.flush())) return;
      const listing = await call('entry:trash', path);
      if (!listing) return;
      applyListing(listing);
      // Cierra la nota, o avisa si se ha escrito algo mientras tanto.
      await affected?.checkDisk();
    },
    connect: () => {
      const disconnect = [
        window.grafo.on('vault:changed', ({ listing, changedNotes }) => {
          if (listing) applyListing(listing);
          const path = session?.state.path;
          if (path === undefined) return;
          const isMissing = listing !== null && !listing.notes.some((note) => note.path === path);
          if (isMissing || changedNotes.includes(path)) void session?.checkDisk();
        }),
        window.grafo.on('index:status', (indexStatus) => {
          set({ indexStatus });
        }),
        window.grafo.on('vault:watch-failed', () => {
          set({ error: 'vault-not-watched' });
        }),
        window.grafo.on('window:close-request', () => {
          void (async () => {
            const saved = session === null || (await session.flush());
            await call('window:close-reply', saved);
          })();
        }),
      ];
      // Recargar la ventana descartaría lo pendiente: se cancela y se guarda.
      const beforeUnload = (event: BeforeUnloadEvent): void => {
        if (!session?.hasUnsavedChanges) return;
        event.preventDefault();
        void session.flush();
      };
      window.addEventListener('beforeunload', beforeUnload);
      return () => {
        for (const off of disconnect) off();
        window.removeEventListener('beforeunload', beforeUnload);
      };
    },
    dismissError: () => {
      set({ error: null });
    },
    dismissNotice: () => {
      set({ notice: null });
    },
  };
});
