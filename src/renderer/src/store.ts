import { create } from 'zustand';
import type { ErrorCode } from '../../shared/errors';
import { DEFAULT_GRAPH_SETTINGS, type GraphSettings } from '../../shared/graph';
import type { IpcArgs, IpcChannel, IpcResult } from '../../shared/ipc';
import type { Preferences } from '../../shared/preferences';
import {
  activateTab,
  activeTab,
  addTab,
  closeTab,
  cycleGroup,
  cycleTab,
  emptyLayout,
  entryOf,
  focusGroup,
  groupsOf,
  mapEntries,
  moveTab,
  openGraph,
  openPath,
  openPaths,
  pruneNotes,
  relocateNotes,
  resizeSplit,
  setMode,
  splitGroup,
  tabShowing,
  travel,
  visiblePaths,
  type GraphKind,
  type Layout,
  type Side,
} from '../../shared/layout';
import { newNotePath, type LinkTarget } from '../../shared/links';
import type { LinkText } from '../../shared/parser/linkText';
import {
  DEFAULT_ORGANIZATION,
  relocateOrganization,
  toggleBookmark,
  type Bookmark,
  type Organization,
} from '../../shared/organization';
import { documentsOf } from '../../shared/tree';
import { dailyNotePath, fillTemplate } from '../../shared/templates';
import {
  CANVAS_EXTENSION,
  DOCUMENT_EXTENSION,
  foldCase,
  isInside,
  noteNameOf,
  parentOf,
  relocatePath,
} from '../../shared/paths';
import type {
  AppSettings,
  EditorMode,
  EntryKind,
  EntryMove,
  IndexStatus,
  Language,
  MentionRef,
  NoteListing,
  OpenedVault,
} from '../../shared/types';
import { NoteSession, type ConflictChoice, type NoteState } from './noteSession';

/** Aviso informativo, que no es un error. */
export type Notice =
  | {
      kind:
        | 'links-not-updated'
        | 'copy-saved'
        | 'broken-link'
        | 'attachment-folder'
        | 'properties-skipped';
      name: string;
    }
  /** `name` es el plugin que lo envía. */
  | { kind: 'plugin'; name: string; text: string }
  | { kind: 'links-updated' | 'move-undone'; name: string; move: EntryMove };

/** Parte de una nota: un encabezado o un bloque. */
export type Subpath = Pick<LinkText, 'heading' | 'block'>;

/** Adónde ir dentro de la nota abierta. La línea se cuenta desde 1. */
export type Jump = Subpath | { line: number };

const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

/** Lo que se elige en la ventana de búsqueda rápida. */
export type PaletteMode = 'notes' | 'commands' | 'move' | 'attachments' | 'templates' | 'card';

export type SidebarView = 'files' | 'search' | 'tags' | 'bookmarks' | `plugin:${string}`;
export type SettingsView = 'appearance' | 'shortcuts' | 'recovery' | 'plugins';
export type PanelView = 'links' | 'outline';

/** Algo que debe hacer el editor del panel activo. */
export type EditorRequest = { kind: 'template'; text: string } | { kind: 'property'; name: string };

const MAX_RECENT_NOTES = 20;
const LAYOUT_SAVE_DELAY_MS = 500;
/** Anotan la línea que se ve en cada editor abierto, sin esperar a que acabe el desplazamiento. */
export const lineSavers = new Set<() => void>();
const GRAPH_SAVE_DELAY_MS = 500;

export interface AppState {
  /** `null` hasta que main responde con las preferencias. */
  settings: AppSettings | null;
  vault: OpenedVault | null;
  /** `null` hasta el primer aviso del índice. */
  indexStatus: IndexStatus | null;
  busy: boolean;
  error: ErrorCode | null;
  notice: Notice | null;
  layout: Layout;
  /** Notas y canvas cargados, por su ruta: las visibles y las que no se han podido guardar. */
  notes: ReadonlyMap<string, NoteState>;
  /** Nota o canvas visible en el panel activo. */
  file: NoteState | null;
  /** Lo mismo, si es una nota. */
  note: NoteState | null;
  /** Parte de la nota a la que hay que ir en cuanto se vea esa entrada del historial. */
  jump: { entry: string; to: Jump } | null;
  /** El editor del panel activo debe tomar el foco en cuanto muestre la nota. */
  focusRequested: boolean;
  /** Filtros, colores y fuerzas de los dos grafos de la bóveda. */
  graphSettings: GraphSettings;
  expanded: ReadonlySet<string>;
  /** Elemento cuyo nombre se está editando. `isNew` si se acaba de crear. */
  renaming: { path: string; isNew: boolean } | null;
  /** Ventana de búsqueda rápida. `target` es lo que se va a mover, si se está moviendo algo. */
  palette: { mode: PaletteMode; target: string | null } | null;
  sidebar: SidebarView;
  /** Lo que muestra el panel derecho. */
  panel: PanelView;
  organization: Organization;
  /** Si se ve la configuración de notas diarias y plantillas. */
  isConfiguring: boolean;
  /** Apartado abierto de la ventana de ajustes. */
  settingsView: SettingsView | null;
  /** Historial de versiones. `path` es el archivo que se muestra al abrirlo. */
  history: { path: string | null } | null;
  editorRequest: EditorRequest | null;
  /** Archivo que el canvas del panel activo debe añadir como tarjeta. */
  cardRequest: string | null;
  /** Fila del árbol que debe quedar a la vista al mostrarlo. */
  revealed: string | null;
  searchText: string;
  /** Cambia cada vez que se pide buscar: el campo debe recibir el foco. */
  searchRequest: number;
  /** Notas abiertas en esta sesión, la última primero. */
  recentNotes: readonly string[];
  loadSettings: () => Promise<void>;
  setLanguage: (language: Language) => Promise<void>;
  setEditorMode: (mode: EditorMode) => Promise<void>;
  changePreferences: (change: Partial<Preferences>) => Promise<void>;
  openSettings: (view: SettingsView | null) => void;
  openHistory: (path: string | null) => void;
  closeHistory: () => void;
  /** Vuelve a una versión guardada. Devuelve si se ha podido. */
  restoreVersion: (path: string, at: number) => Promise<boolean>;
  reportError: (error: ErrorCode) => void;
  notifyFromPlugin: (name: string, text: string) => void;
  pickVault: () => Promise<void>;
  createVault: () => Promise<void>;
  openRecent: (path: string) => Promise<void>;
  forgetRecent: (path: string) => Promise<void>;
  closeVault: () => Promise<void>;
  rebuildIndex: () => Promise<void>;
  /** Abre la nota en la pestaña visible o en una nueva. Devuelve si se ha podido. */
  openNote: (path: string, inNewTab?: boolean) => Promise<boolean>;
  editNote: (path: string, snapshot: () => string) => void;
  /** Texto actual de una nota abierta, con lo que falte por guardar. */
  textOf: (path: string) => string;
  openGraph: (kind: GraphKind) => Promise<void>;
  changeGraph: (change: Partial<GraphSettings>) => void;
  newTab: () => Promise<void>;
  showTab: (id: string) => Promise<void>;
  /** Cierra la pestaña, o la visible. Si su nota no se puede guardar, sigue abierta. */
  closeTab: (id?: string) => Promise<void>;
  cycleTab: (steps: number) => Promise<void>;
  moveTab: (id: string, group: string, index?: number) => Promise<void>;
  /** Lleva la pestaña a un panel nuevo, al lado de `group`. */
  splitWith: (id: string, group: string, side: Side) => Promise<void>;
  /** Abre otra vista de la nota visible en un panel nuevo. */
  split: (side: Side) => Promise<void>;
  focusPane: (id: string) => void;
  nextPane: () => void;
  resizePane: (split: string, index: number, delta: number) => void;
  /** Atrás con un número negativo, adelante con uno positivo. */
  travel: (steps: number) => Promise<void>;
  rememberLine: (entry: string, line: number) => void;
  /** Crea una nota con esa ruta desde la raíz, sin `.md`, y la abre. Si ya existe, solo la abre. */
  createNote: (name: string) => Promise<void>;
  /** Pone el cursor en la nota abierta. */
  focusNote: () => void;
  noteFocused: () => void;
  jumped: () => void;
  openPalette: (mode: PaletteMode, target?: string) => void;
  closePalette: () => void;
  showFiles: () => void;
  showSidebar: (view: SidebarView) => void;
  revealFolder: (path: string) => void;
  /** Muestra esa parte del panel derecho, o lo cierra si ya se veía. */
  togglePanel: (view: PanelView) => Promise<void>;
  changeOrganization: (change: Partial<Organization>) => void;
  toggleBookmark: (bookmark: Bookmark) => void;
  configure: (isOpen: boolean) => void;
  /** Abre la nota de hoy. Si no existe, la crea con su plantilla. */
  openDaily: () => Promise<void>;
  insertTemplate: (path: string) => Promise<void>;
  requestProperty: (name: string) => void;
  editorRequestDone: () => void;
  requestCard: (path: string | null) => void;
  reportSkippedProperties: () => void;
  showSearch: () => void;
  setSearchText: (text: string) => void;
  openNoteAt: (path: string, line: number, inNewTab?: boolean) => Promise<void>;
  setLinksPanel: (isOpen: boolean) => Promise<void>;
  /** Enlaza una mención a `path`. Devuelve si se ha podido. */
  linkMention: (path: string, mention: MentionRef) => Promise<boolean>;
  undoMove: (id: string) => Promise<void>;
  /** Abre el destino de un enlace escrito en la nota `source`. Si está roto, crea la nota. */
  followLink: (source: string, link: LinkTarget & Subpath, inNewTab?: boolean) => Promise<void>;
  openWeb: (url: string) => Promise<void>;
  /** Descarga una imagen de internet. `null` si no se ha podido. */
  loadWebImage: (url: string) => Promise<string | null>;
  /** Guarda una imagen pegada o arrastrada y devuelve su ruta, o `null` si no se ha podido. */
  saveImage: (file: File) => Promise<string | null>;
  setAttachmentFolder: (folder: string) => Promise<void>;
  retrySave: (path: string) => Promise<void>;
  discardChanges: (path: string) => Promise<void>;
  resolveConflict: (path: string, choice: ConflictChoice) => Promise<void>;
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
  /** Una por nota, aunque se vea en varios paneles: así hay un único guardado. */
  const sessions = new Set<NoteSession>();
  const sessionOf = (path: string): NoteSession | undefined =>
    [...sessions].find(({ state }) => state.path === path);
  /** Cambios de la disposición, de uno en uno: cada uno puede tener que leer y guardar notas. */
  let queue: Promise<unknown> = Promise.resolve();
  /** Mientras se cambian rutas, las de las notas y las de las pestañas no coinciden. */
  let isRelocating = false;
  let layoutTimer: ReturnType<typeof setTimeout> | undefined;
  let graphTimer: ReturnType<typeof setTimeout> | undefined;

  async function call<C extends IpcChannel>(
    channel: C,
    ...args: IpcArgs<C>
  ): Promise<IpcResult<C> | undefined> {
    const reply = await window.grafo.invoke(channel, ...args);
    if (reply.ok) return reply.value;
    set({ error: reply.code });
    return undefined;
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.catch(() => undefined);
    return result;
  }

  /** Muestra la disposición y el estado de las notas, y la guarda si ha cambiado. */
  function publish(layout = get().layout): void {
    const state = get();
    if (layout !== state.layout && state.vault) {
      clearTimeout(layoutTimer);
      layoutTimer = setTimeout(() => void saveLayout(), LAYOUT_SAVE_DELAY_MS);
    }
    if (isRelocating) {
      set({ layout });
      return;
    }
    const notes = new Map([...sessions].map((session) => [session.state.path, session.state]));
    const file = notes.get(entryOf(activeTab(layout))?.path ?? '') ?? null;
    const note = file !== null && CANVAS_EXTENSION.test(file.path) ? null : file;
    const { recentNotes } = state;
    set({ layout, notes, file, note });
    if (file !== null && file.path !== recentNotes[0]) {
      const others = recentNotes.filter((path) => path !== file.path);
      set({ recentNotes: [file.path, ...others].slice(0, MAX_RECENT_NOTES) });
    }
  }

  async function saveLayout(): Promise<void> {
    for (const saveLine of lineSavers) saveLine();
    clearTimeout(layoutTimer);
    layoutTimer = undefined;
    // Si falla, solo se pierde la disposición: no merece interrumpir.
    if (get().vault) await window.grafo.invoke('layout:save', get().layout);
  }

  async function saveGraphSettings(): Promise<void> {
    if (graphTimer === undefined) return;
    clearTimeout(graphTimer);
    graphTimer = undefined;
    if (get().vault) await window.grafo.invoke('graph:save-settings', get().graphSettings);
  }

  async function load(path: string): Promise<boolean> {
    const content = await call('note:read', path);
    if (!content) return false;
    const session: NoteSession = new NoteSession(
      path,
      content,
      {
        read: (target) => window.grafo.invoke('note:read', target),
        save: (target, text, expected) => window.grafo.invoke('note:save', target, text, expected),
        saveCopy: (target, text) => window.grafo.invoke('note:save-copy', target, text),
      },
      {
        onChange: ({ status }) => {
          if (!sessions.has(session)) return;
          publish();
          if (status === 'saved') release();
        },
        onError: (error) => {
          set({ error });
        },
        onGone: () => {
          const gone = session.state.path;
          if (!sessions.delete(session)) return;
          void change((layout) => pruneNotes(layout, (kept) => kept !== gone));
        },
        onCopySaved: (copy) => {
          set({ notice: { kind: 'copy-saved', name: noteNameOf(copy) } });
        },
      },
    );
    sessions.add(session);
    return true;
  }

  /** Cierra las notas que ya no se ven y no tienen nada pendiente. Las demás se guardan antes. */
  function release(): void {
    if (isRelocating) return;
    const visible = new Set(visiblePaths(get().layout));
    let hasClosed = false;
    for (const session of sessions) {
      if (visible.has(session.state.path)) continue;
      if (session.hasUnsavedChanges) {
        // Al terminar de guardarse vuelve aquí. Si falla, la pestaña lo indica.
        if (session.state.status === 'dirty' && !session.state.conflict) void session.flush();
        continue;
      }
      session.close();
      sessions.delete(session);
      hasClosed = true;
    }
    if (hasClosed) publish();
  }

  /**
   * Cambia la disposición. Antes carga las notas que van a verse y guarda las que dejan de estar
   * abiertas: si alguna no se puede guardar, la muestra y no cambia nada. Sin `required`, las que
   * no se puedan leer se cierran.
   */
  function change(update: (layout: Layout) => Layout, required?: string): Promise<boolean> {
    return enqueue(async () => {
      const unreadable = new Set<string>();
      for (;;) {
        // Se calcula otra vez tras cada espera: mientras tanto ha podido cambiar algo.
        const { layout } = get();
        const next = pruneNotes(update(layout), (path) => !unreadable.has(path));
        if (next === layout) return true;
        const missing = visiblePaths(next).find((path) => !sessionOf(path));
        if (missing !== undefined) {
          if (await load(missing)) continue;
          if (missing === required) return false;
          unreadable.add(missing);
          continue;
        }
        const kept = openPaths(next);
        const leaving = [...sessions].find(
          ({ hasUnsavedChanges, state }) => hasUnsavedChanges && !kept.has(state.path),
        );
        if (leaving) {
          if (await leaving.flush()) continue;
          const tab = tabShowing(get().layout, leaving.state.path);
          if (tab) publish(activateTab(get().layout, tab.id));
          return false;
        }
        publish(next);
        release();
        return true;
      }
    });
  }

  /** Cierra las pestañas de lo que se ha borrado. Las notas cargadas deciden por su cuenta. */
  async function pruneMissing(): Promise<void> {
    const { vault } = get();
    if (!vault) return;
    const existing = new Set(documentsOf(vault).map(({ path }) => path));
    await change((layout) =>
      pruneNotes(
        layout,
        (path) =>
          existing.has(path) ||
          sessionOf(path) !== undefined ||
          vault.unreadableFolders.some((folder) => isInside(path, folder)),
      ),
    );
  }

  /** Devuelve `false` si queda algo sin guardar. */
  async function flushAll(): Promise<boolean> {
    const saved = await Promise.all([...sessions].map((session) => session.flush()));
    return saved.every(Boolean);
  }

  async function restoreLayout(vault: OpenedVault): Promise<void> {
    const reply = await window.grafo.invoke('layout:load');
    const saved = (reply.ok ? reply.value : null) ?? emptyLayout();
    const existing = new Set(documentsOf(vault).map(({ path }) => path));
    const layout = pruneNotes(saved, (path) => existing.has(path));
    await change(() => layout);
  }

  async function open(request: () => Promise<OpenedVault | null | undefined>): Promise<void> {
    set({ busy: true, error: null });
    const vault = await request();
    if (vault) {
      const graph = await window.grafo.invoke('graph:load-settings');
      set({ graphSettings: (graph.ok ? graph.value : null) ?? DEFAULT_GRAPH_SETTINGS });
      const organization = await window.grafo.invoke('organization:load');
      set({
        organization: (organization.ok ? organization.value : null) ?? DEFAULT_ORGANIZATION,
      });
      await restoreLayout(vault);
      set({ vault });
    }
    // Abrir una bóveda cambia la lista de recientes.
    const settings = await call('settings:get');
    set({ busy: false, ...(settings && { settings }) });
  }

  function setOrganization(organization: Organization): void {
    set({ organization });
    void call('organization:save', organization);
  }

  /** Texto de una plantilla con sus variables ya sustituidas. `null` si no se puede leer. */
  async function readTemplate(path: string, title: string, now: Date): Promise<string | null> {
    if (!get().vault?.notes.some((note) => note.path === path)) {
      set({ notice: { kind: 'broken-link', name: path } });
      return null;
    }
    // Puede estar abierta y tener algo sin guardar.
    const text = sessionOf(path)?.currentText ?? (await call('note:read', path))?.text;
    const language = get().settings?.language ?? 'es';
    return text === undefined ? null : fillTemplate(text, { title, now, language });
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

  /**
   * Cambia la ruta de un elemento y la de todo lo que cuelga de él, incluidas las notas abiertas.
   * También puede cambiar sus enlaces, así que después se comparan con el disco.
   */
  async function relocate(
    from: string,
    request: () => Promise<EntryMove | undefined>,
  ): Promise<EntryMove | null> {
    const move = await enqueue(async () => {
      const done: { move: EntryMove | null } = { move: null };
      const affected = [...sessions].filter(({ state }) => isInside(state.path, from));
      const others = [...sessions].filter((session) => !affected.includes(session));
      await Promise.all(others.map((session) => session.flush()));

      /** Retiene los guardados de todas las afectadas mientras cambia la ruta. */
      const run = async (index: number): Promise<string | null> => {
        const session = affected[index];
        if (!session) {
          done.move = (await request()) ?? null;
          return done.move?.path ?? null;
        }
        const result: { to: string | null } = { to: null };
        await session.relocate(async () => {
          result.to = await run(index + 1);
          return result.to === null ? null : relocatePath(session.state.path, from, result.to);
        });
        return result.to;
      };

      isRelocating = true;
      try {
        await run(0);
      } finally {
        isRelocating = false;
        const to = done.move?.path;
        publish(to === undefined ? undefined : relocateNotes(get().layout, from, to));
      }
      if (done.move === null) return null;
      const { path, listing } = done.move;
      applyListing(listing);
      const { organization } = get();
      const relocated = relocateOrganization(organization, from, path);
      if (JSON.stringify(relocated) !== JSON.stringify(organization)) setOrganization(relocated);
      set((state) => ({
        // El cambio anterior ya no se puede deshacer.
        notice: null,
        expanded: new Set([...state.expanded].map((folder) => relocatePath(folder, from, path))),
        recentNotes: [
          ...new Set(state.recentNotes.map((recent) => relocatePath(recent, from, path))),
        ],
      }));
      return done.move;
    });
    if (move !== null) await Promise.all([...sessions].map((session) => session.checkDisk()));
    return move;
  }

  function jumpTo(path: string, to: Jump): void {
    const entry = entryOf(activeTab(get().layout));
    if (entry?.path === path) set({ jump: { entry: entry.id, to } });
  }

  function reportMove(name: string, move: EntryMove): void {
    if (!move.isIndexed) set({ notice: { kind: 'links-not-updated', name } });
    else if (move.updated > 0 || move.skipped.length > 0) {
      set({ notice: { kind: 'links-updated', name, move } });
    }
  }

  return {
    settings: null,
    vault: null,
    indexStatus: null,
    busy: false,
    error: null,
    notice: null,
    layout: emptyLayout(),
    notes: new Map(),
    file: null,
    note: null,
    jump: null,
    focusRequested: false,
    graphSettings: DEFAULT_GRAPH_SETTINGS,
    expanded: new Set(),
    renaming: null,
    palette: null,
    sidebar: 'files',
    panel: 'links',
    organization: DEFAULT_ORGANIZATION,
    isConfiguring: false,
    settingsView: null,
    history: null,
    editorRequest: null,
    cardRequest: null,
    revealed: null,
    searchText: '',
    searchRequest: 0,
    recentNotes: [],
    loadSettings: async () => {
      const settings = await call('settings:get');
      if (settings) set({ settings });
    },
    setLanguage: async (language) => {
      const settings = await call('settings:set-language', language);
      if (settings) set({ settings });
    },
    setEditorMode: async (mode) => {
      publish(setMode(get().layout, mode));
      // Las pestañas nuevas empiezan con el último modo elegido.
      const settings = await call('settings:set-editor-mode', mode);
      if (settings) set({ settings });
    },
    changePreferences: async (changed) => {
      const settings = await call('settings:change', changed);
      if (settings) set({ settings });
    },
    openSettings: (settingsView) => {
      set({ settingsView, history: null });
    },
    openHistory: (path) => {
      set({ history: { path }, settingsView: null });
    },
    closeHistory: () => {
      set({ history: null });
    },
    restoreVersion: async (path, at) => {
      // Lo que falte por guardar también debe quedar en el historial.
      if ((await sessionOf(path)?.flush()) === false) return false;
      const restored = await call('history:restore', path, at);
      if (!restored) return false;
      applyListing(restored.listing);
      await sessionOf(path)?.checkDisk();
      return get().openNote(path);
    },
    reportError: (error) => {
      set({ error });
    },
    notifyFromPlugin: (name, text) => {
      set({ notice: { kind: 'plugin', name, text } });
    },
    pickVault: () => open(() => call('vault:pick')),
    createVault: () => open(() => call('vault:create')),
    openRecent: (path) => open(() => call('vault:open-recent', path)),
    forgetRecent: async (path) => {
      const settings = await call('vault:forget-recent', path);
      if (settings) set({ settings });
    },
    closeVault: async () => {
      const isClosed = await enqueue(async () => {
        if (!(await flushAll())) return false;
        await saveLayout();
        await saveGraphSettings();
        for (const session of sessions) session.close();
        sessions.clear();
        await call('vault:close');
        return true;
      });
      if (!isClosed) return;
      set({
        vault: null,
        layout: emptyLayout(),
        notes: new Map(),
        jump: null,
        indexStatus: null,
        error: null,
        notice: null,
        file: null,
        note: null,
        expanded: new Set(),
        renaming: null,
        palette: null,
        sidebar: 'files',
        organization: DEFAULT_ORGANIZATION,
        isConfiguring: false,
        settingsView: null,
        history: null,
        editorRequest: null,
        cardRequest: null,
        revealed: null,
        searchText: '',
        recentNotes: [],
      });
    },
    rebuildIndex: async () => {
      await call('index:rebuild');
    },
    openNote: async (path, inNewTab = false) => {
      const mode = get().settings?.editorMode ?? 'live';
      return change(
        (layout) => (inNewTab ? addTab(layout, mode, path) : openPath(layout, path, mode)),
        path,
      );
    },
    editNote: (path, snapshot) => {
      sessionOf(path)?.edit(snapshot);
    },
    textOf: (path) => sessionOf(path)?.currentText ?? '',
    openGraph: async (kind) => {
      await change((layout) => openGraph(layout, kind, get().settings?.editorMode ?? 'live'));
    },
    changeGraph: (changed) => {
      set(({ graphSettings }) => ({ graphSettings: { ...graphSettings, ...changed } }));
      clearTimeout(graphTimer);
      graphTimer = setTimeout(() => void saveGraphSettings(), GRAPH_SAVE_DELAY_MS);
    },
    newTab: async () => {
      await change((layout) => addTab(layout, get().settings?.editorMode ?? 'live'));
    },
    showTab: async (id) => {
      const tabs = groupsOf(get().layout.root).flatMap((group) => group.tabs);
      const path = entryOf(tabs.find((tab) => tab.id === id) ?? null)?.path;
      await change((layout) => activateTab(layout, id), path);
    },
    closeTab: async (id) => {
      const target = id ?? activeTab(get().layout)?.id;
      if (target !== undefined) await change((layout) => closeTab(layout, target));
    },
    cycleTab: async (steps) => {
      const next = cycleTab(get().layout, steps);
      const id = activeTab(next)?.id;
      if (id !== undefined) await get().showTab(id);
    },
    moveTab: async (id, group, index) => {
      await change((layout) => moveTab(layout, id, group, index));
    },
    splitWith: async (id, group, side) => {
      await change((layout) => splitGroup(layout, group, side, id, false));
    },
    split: async (side) => {
      const { layout: current } = get();
      const id = activeTab(current)?.id;
      if (id === undefined) return;
      await change((layout) => splitGroup(layout, current.focused, side, id, true));
    },
    focusPane: (id) => {
      const layout = focusGroup(get().layout, id);
      if (layout !== get().layout) publish(layout);
    },
    nextPane: () => {
      publish(cycleGroup(get().layout));
    },
    resizePane: (split, index, delta) => {
      publish(resizeSplit(get().layout, split, index, delta));
    },
    travel: async (steps) => {
      const path = entryOf(activeTab(travel(get().layout, steps)))?.path;
      await change((layout) => travel(layout, steps), path);
    },
    rememberLine: (id, line) => {
      const layout = mapEntries(get().layout, (entry) =>
        entry.id === id && entry.line !== line ? { ...entry, line } : entry,
      );
      if (layout !== get().layout) publish(layout);
    },
    followLink: async (source, { kind, target, heading, block }, inNewTab) => {
      const paths = await call('link:resolve', source, [{ kind, target }]);
      if (!paths) return;
      const path = paths[0] ?? null;
      if (path === null) {
        if (newNotePath({ kind, target }, source) === null) {
          set({ notice: { kind: 'broken-link', name: target } });
          return;
        }
        const change = await call('link:create', source, { kind, target });
        if (!change) return;
        applyListing(change.listing);
        expand(parentOf(change.path));
        await get().openNote(change.path, inNewTab);
      } else if (DOCUMENT_EXTENSION.test(path)) {
        if (!(await get().openNote(path, inNewTab))) return;
        if (heading !== null || block !== null) jumpTo(path, { heading, block });
      } else {
        await call('entry:reveal', path);
      }
    },
    createNote: async (name) => {
      const link = { kind: 'wikilink', target: `/${name}` } as const;
      const change = await call('link:create', '/', link);
      if (!change) return;
      applyListing(change.listing);
      expand(parentOf(change.path));
      await get().openNote(change.path);
    },
    focusNote: () => {
      // Si mientras tanto se ha abierto la paleta, lo que se escribe es para ella.
      set(({ file, palette }) => ({ focusRequested: file !== null && palette === null }));
    },
    noteFocused: () => {
      set({ focusRequested: false });
    },
    jumped: () => {
      set({ jump: null });
    },
    openPalette: (mode, target) => {
      set({ palette: { mode, target: target ?? null } });
    },
    closePalette: () => {
      set({ palette: null });
    },
    showFiles: () => {
      set({ sidebar: 'files', revealed: null });
    },
    showSidebar: (sidebar) => {
      set({ sidebar });
    },
    revealFolder: (path) => {
      expand(path);
      set({ sidebar: 'files', revealed: path });
    },
    togglePanel: async (panel) => {
      const isShown = get().settings?.linksPanel === true && get().panel === panel;
      set({ panel });
      if (isShown || !get().settings?.linksPanel) await get().setLinksPanel(!isShown);
    },
    changeOrganization: (change) => {
      setOrganization({ ...get().organization, ...change });
    },
    toggleBookmark: (bookmark) => {
      const { organization } = get();
      const bookmarks = toggleBookmark(organization.bookmarks, bookmark);
      setOrganization({ ...organization, bookmarks });
      if (bookmarks.length > organization.bookmarks.length) set({ sidebar: 'bookmarks' });
    },
    configure: (isConfiguring) => {
      set({ isConfiguring });
    },
    openDaily: async () => {
      const { organization, settings, vault } = get();
      const now = new Date();
      const wanted = dailyNotePath(organization.daily, now, settings?.language ?? 'es');
      if (wanted === null) {
        set({ isConfiguring: true });
        return;
      }
      const existing = vault?.notes.find(({ path }) => foldCase(path) === foldCase(wanted));
      if (existing) {
        await get().openNote(existing.path);
        return;
      }
      const { template } = organization.daily;
      const text = template === '' ? '' : await readTemplate(template, noteNameOf(wanted), now);
      if (text === null) return;
      const change = await call('note:create', wanted, text);
      if (!change) return;
      applyListing(change.listing);
      expand(parentOf(change.path));
      await get().openNote(change.path);
    },
    insertTemplate: async (path) => {
      const { note } = get();
      if (note === null) return;
      const text = await readTemplate(path, noteNameOf(note.path), new Date());
      // Mientras se leía se ha podido pasar a otra nota.
      if (text !== null && get().note?.path === note.path) {
        set({ editorRequest: { kind: 'template', text } });
      }
    },
    requestProperty: (name) => {
      set({ editorRequest: { kind: 'property', name } });
    },
    editorRequestDone: () => {
      set({ editorRequest: null });
    },
    requestCard: (cardRequest) => {
      set({ cardRequest });
    },
    reportSkippedProperties: () => {
      set({ notice: { kind: 'properties-skipped', name: '' } });
    },
    showSearch: () => {
      set(({ searchRequest }) => ({ sidebar: 'search', searchRequest: searchRequest + 1 }));
    },
    setSearchText: (searchText) => {
      set({ searchText });
    },
    openNoteAt: async (path, line, inNewTab) => {
      if (await get().openNote(path, inNewTab)) jumpTo(path, { line });
    },
    setLinksPanel: async (isOpen) => {
      const settings = await call('settings:set-links-panel', isOpen);
      if (settings) set({ settings });
    },
    linkMention: async (path, { path: source, version, start, end }) => {
      const mention = { path: source, version, start, end };
      return (await call('links:link-mention', path, mention)) !== undefined;
    },
    openWeb: async (url) => {
      await call('web:open', url);
    },
    loadWebImage: async (url) => (await call('web:load-image', url)) ?? null,
    saveImage: async (file) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        set({ error: 'attachment-too-large' });
        return null;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      return (await call('attachment:save', file.name, file.type, bytes)) ?? null;
    },
    setAttachmentFolder: async (folder) => {
      const settings = await call('attachment:set-folder', folder);
      if (settings) set({ settings, notice: { kind: 'attachment-folder', name: folder } });
    },
    retrySave: async (path) => {
      await sessionOf(path)?.flush();
    },
    discardChanges: async (path) => {
      await sessionOf(path)?.discard();
    },
    resolveConflict: async (path, choice) => {
      await sessionOf(path)?.resolve(choice);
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
      set({ sidebar: 'files', renaming: { path: change.path, isNew: true } });
      if (kind !== 'folder') await get().openNote(change.path);
    },
    startRenaming: (path) => {
      // El nombre se escribe en su fila del árbol, que tiene que estar a la vista.
      expand(parentOf(path));
      set({ sidebar: 'files', renaming: { path, isNew: false } });
    },
    cancelRenaming: () => {
      set({ renaming: null });
    },
    renameEntry: async (path, name) => {
      set({ renaming: null });
      const move = await relocate(path, () => call('entry:rename', path, name));
      if (move) reportMove(noteNameOf(path), move);
    },
    moveEntry: async (path, folder) => {
      if (parentOf(path) === folder) return;
      const move = await relocate(path, () => call('entry:move', path, folder));
      if (!move) return;
      expand(folder);
      reportMove(noteNameOf(path), move);
    },
    undoMove: async (id) => {
      const { notice } = get();
      if (notice?.kind !== 'links-updated') return;
      const from = notice.move.path;
      const move = await relocate(from, () => call('entry:undo-move', id));
      if (!move) return;
      expand(parentOf(move.path));
      set({ notice: { kind: 'move-undone', name: noteNameOf(move.path), move } });
    },
    trashEntry: async (path) => {
      const affected = [...sessions].filter(({ state }) => isInside(state.path, path));
      const saved = await Promise.all(affected.map((session) => session.flush()));
      if (!saved.every(Boolean)) return;
      const listing = await call('entry:trash', path);
      if (!listing) return;
      applyListing(listing);
      // Cierra las notas, o avisa si se ha escrito algo mientras tanto.
      await Promise.all(affected.map((session) => session.checkDisk()));
      await pruneMissing();
    },
    connect: () => {
      const disconnect = [
        window.grafo.on('vault:changed', ({ listing, changedNotes }) => {
          if (listing) applyListing(listing);
          const existing = listing && new Set(documentsOf(listing).map(({ path }) => path));
          for (const session of sessions) {
            const { path } = session.state;
            if (existing?.has(path) === false || changedNotes.includes(path)) {
              void session.checkDisk();
            }
          }
          if (listing) void pruneMissing();
        }),
        window.grafo.on('index:status', (indexStatus) => {
          set({ indexStatus });
        }),
        window.grafo.on('vault:watch-failed', () => {
          set({ error: 'vault-not-watched' });
        }),
        window.grafo.on('window:close-request', () => {
          void (async () => {
            const saved = await flushAll();
            await saveLayout();
            await saveGraphSettings();
            await call('window:close-reply', saved);
          })();
        }),
      ];
      // Recargar la ventana descartaría lo pendiente: se cancela y se guarda.
      const beforeUnload = (event: BeforeUnloadEvent): void => {
        if (![...sessions].some(({ hasUnsavedChanges }) => hasUnsavedChanges)) return;
        event.preventDefault();
        void flushAll();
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
