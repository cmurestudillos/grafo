/** Plugins de la bóveda abierta y lo que ha registrado cada uno. */
import { create } from 'zustand';
import type { IpcReply } from '../../../shared/ipc';
import { NOTE_EXTENSION } from '../../../shared/paths';
import type { PluginInfo } from '../../../shared/plugins';
import { useAppStore } from '../store';
import type { NoteAccess, PluginConnection, PluginItem } from './connection';

export interface Running {
  commands: PluginItem[];
  views: PluginItem[];
  hasProcessor: boolean;
  /** Último error, o `null`. */
  error: string | null;
  isStuck: boolean;
  /** Cambia al reiniciarlo. */
  attempt: number;
}

interface PluginState {
  plugins: readonly PluginInfo[];
  running: Readonly<Record<string, Running>>;
  /** Cambia cuando cambian los post-procesadores. Vacío si no hay ninguno. */
  processors: string;
  load: () => Promise<void>;
  enable: (plugin: PluginInfo) => Promise<void>;
  disable: (id: string) => Promise<void>;
  restart: (id: string) => void;
  update: (id: string, change: (running: Running) => Partial<Running>) => void;
  /** Al cerrar la bóveda. */
  clear: () => void;
}

const NEW: Running = {
  ...{ commands: [], views: [], hasProcessor: false },
  ...{ error: null, isStuck: false, attempt: 0 },
};

const connections = new Map<string, PluginConnection>();

export const connectionOf = (id: string): PluginConnection | undefined => connections.get(id);

export function setConnection(id: string, connection: PluginConnection | null): void {
  connections.get(id)?.close();
  if (connection) connections.set(id, connection);
  else connections.delete(id);
}

const processorsOf = (running: PluginState['running']): string =>
  Object.entries(running)
    .filter(([, { hasProcessor, isStuck }]) => hasProcessor && !isStuck)
    .map(([id, { attempt }]) => `${id}:${attempt}`)
    .join(' ');

export const usePluginStore = create<PluginState>()((set, get) => {
  const receive = (reply: IpcReply<PluginInfo[]>): void => {
    if (!reply.ok) {
      useAppStore.getState().reportError(reply.code);
      return;
    }
    const before = new Map(get().plugins.map((plugin) => [plugin.id, plugin]));
    const running = Object.fromEntries(
      reply.value
        .filter(({ state }) => state === 'enabled')
        .map(({ id, hash }) => {
          const known = before.get(id)?.hash === hash ? get().running[id] : undefined;
          return [id, known ?? { ...NEW, attempt: (get().running[id]?.attempt ?? 0) + 1 }];
        }),
    );
    set({ plugins: reply.value, running, processors: processorsOf(running) });
  };

  return {
    plugins: [],
    running: {},
    processors: '',
    load: async () => {
      receive(await window.grafo.invoke('plugins:list'));
    },
    enable: async ({ id, hash }) => {
      receive(await window.grafo.invoke('plugins:enable', id, hash));
    },
    disable: async (id) => {
      receive(await window.grafo.invoke('plugins:disable', id));
    },
    restart: (id) => {
      get().update(id, ({ attempt }) => ({ ...NEW, attempt: attempt + 1 }));
    },
    update: (id, change) => {
      const current = get().running[id];
      if (!current) return;
      const running = { ...get().running, [id]: { ...current, ...change(current) } };
      set({ running, processors: processorsOf(running) });
    },
    clear: () => {
      set({ plugins: [], running: {}, processors: '' });
    },
  };
});

export function pluginCommands(): {
  id: string;
  title: string;
  detail: string;
  run: () => void;
}[] {
  const { plugins, running } = usePluginStore.getState();
  return plugins.flatMap(({ id: plugin, name }) =>
    (running[plugin]?.isStuck === false ? running[plugin].commands : []).map((command) => ({
      id: `plugin:${plugin}:${command.id}`,
      title: command.name,
      detail: name,
      run: () => {
        connectionOf(plugin)?.run(command.id);
      },
    })),
  );
}

/** Pasa el HTML por los post-procesadores, uno detrás de otro. */
export async function postProcess(html: string, path: string): Promise<string> {
  let result = html;
  for (const [id, { hasProcessor, isStuck }] of Object.entries(usePluginStore.getState().running)) {
    if (hasProcessor && !isStuck)
      result = (await connectionOf(id)?.process(result, path)) ?? result;
  }
  return result;
}

async function valueOf<T>(reply: Promise<IpcReply<T>>): Promise<T> {
  const result = await reply;
  if (!result.ok) throw new Error(result.code);
  return result.value;
}

/** Los permisos ya se han comprobado al llegar aquí. Los errores vuelven al plugin. */
export const noteAccess: NoteAccess = {
  list: () => useAppStore.getState().vault?.notes.map(({ path }) => path) ?? [],
  active: () => useAppStore.getState().note?.path ?? null,
  read: async (path) => {
    if (!NOTE_EXTENSION.test(path)) throw new Error('invalid-request');
    const { notes, textOf } = useAppStore.getState();
    if (notes.has(path)) return textOf(path);
    return (await valueOf(window.grafo.invoke('note:read', path))).text;
  },
  write: async (path, text, previous) => {
    if (!NOTE_EXTENSION.test(path)) throw new Error('invalid-request');
    // Si está abierta, lo escrito cuenta como parte del texto anterior.
    await useAppStore.getState().retrySave(path);
    const current = await valueOf(window.grafo.invoke('note:read', path));
    if (current.text !== previous) throw new Error('note-changed');
    const result = await valueOf(window.grafo.invoke('note:save', path, text, current.version));
    if (result.status !== 'saved') throw new Error('note-changed');
  },
  create: async (path, text) => {
    if (!NOTE_EXTENSION.test(path)) throw new Error('invalid-request');
    if (noteAccess.list().includes(path)) throw new Error('entry-already-exists');
    const { path: created } = await valueOf(window.grafo.invoke('note:create', path, ''));
    // Si otra aplicación la ha creado justo antes, no estará vacía y se respeta.
    if (text !== '') await noteAccess.write(created, text, '');
  },
};
