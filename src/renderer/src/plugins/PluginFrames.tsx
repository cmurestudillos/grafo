import { useEffect, useRef } from 'react';
import { PLUGIN_SCHEME, type PluginInfo } from '../../../shared/plugins';
import { PluginIcon } from '../icons';
import { useAppStore, type SidebarView } from '../store';
import { PluginConnection, type PluginItem } from './connection';
import { connectionOf, noteAccess, setConnection, usePluginStore } from './runtime';

const THEME = [
  ...['paper', 'paper-raised', 'ink', 'ink-muted', 'line', 'accent', 'warning'],
  ...['font-ui', 'font-reading'],
];

const viewId = (plugin: string, view: string): SidebarView => `plugin:${plugin}:${view}`;

/** Los colores de Grafo, para que el plugin pueda usarlos. */
function themeCss(): string {
  const style = getComputedStyle(document.documentElement);
  const variables = THEME.map((name) => `--${name}: ${style.getPropertyValue(`--${name}`)};`);
  return `:root { color-scheme: light dark; ${variables.join(' ')} }`;
}

/** Los marcos de todos los plugins activos. Solo se ve el que tenga abierta una de sus vistas. */
export function PluginFrames() {
  const plugins = usePluginStore((state) => state.plugins);
  const running = usePluginStore((state) => state.running);
  const sidebar = useAppStore((state) => state.sidebar);
  const css = useAppStore((state) => state.settings?.css);
  const isCssEnabled = useAppStore((state) => state.settings?.isCssEnabled);
  const activeNote = useAppStore((state) => state.note?.path ?? null);
  const vault = useAppStore((state) => state.vault?.path);

  useEffect(() => {
    const { load, clear } = usePluginStore.getState();
    void load();
    return clear;
  }, [vault]);

  useEffect(() => {
    const update = (): void => {
      for (const id of Object.keys(running)) connectionOf(id)?.setTheme(themeCss());
    };
    update();
    const dark = matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', update);
    return () => {
      dark.removeEventListener('change', update);
    };
  }, [css, isCssEnabled, running]);

  useEffect(() => {
    for (const id of Object.keys(usePluginStore.getState().running)) {
      connectionOf(id)?.setActive(activeNote);
    }
  }, [activeNote]);

  const shown = plugins
    .flatMap(({ id }) => (running[id]?.views ?? []).map((view) => ({ plugin: id, view })))
    .find(({ plugin, view }) => viewId(plugin, view.id) === sidebar);

  // El plugin de la vista abierta ya no está.
  const isLost = sidebar.startsWith('plugin:') && !shown;
  useEffect(() => {
    if (isLost) useAppStore.getState().showFiles();
  }, [isLost]);

  const shownPlugin = shown?.plugin;
  const shownView = shown?.view.id;
  useEffect(() => {
    if (shownPlugin !== undefined && shownView !== undefined) {
      connectionOf(shownPlugin)?.show(shownView);
    }
  }, [shownPlugin, shownView]);

  return (
    <div className="plugin-frames" hidden={!shown}>
      {plugins.map((plugin) => {
        const state = running[plugin.id];
        if (!state || state.isStuck) return null;
        return (
          <PluginFrame
            key={`${plugin.id} ${plugin.hash} ${state.attempt}`}
            plugin={plugin}
            title={shown?.plugin === plugin.id ? shown.view.name : plugin.name}
            isHidden={shown?.plugin !== plugin.id}
          />
        );
      })}
    </div>
  );
}

function PluginFrame({
  plugin,
  title,
  isHidden,
}: {
  plugin: PluginInfo;
  title: string;
  isHidden: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { id, name } = plugin;

  useEffect(
    () => () => {
      setConnection(id, null);
    },
    [id],
  );

  const connect = (): void => {
    const { update } = usePluginStore.getState();
    const add =
      (kind: 'commands' | 'views') =>
      (item: PluginItem): void => {
        update(id, (running) => ({ [kind]: [...running[kind], item] }));
      };
    // Si el plugin recarga su marco, empieza de cero.
    update(id, () => ({ commands: [], views: [], hasProcessor: false }));
    const { port1, port2 } = new MessageChannel();
    const connection = new PluginConnection(plugin, port1, noteAccess, {
      onCommand: add('commands'),
      onView: add('views'),
      onProcessor: () => {
        update(id, () => ({ hasProcessor: true }));
      },
      onNotify: (text) => {
        useAppStore.getState().notifyFromPlugin(name, text);
      },
      onError: (error) => {
        console.warn(`[plugin ${id}]`, error);
        update(id, () => ({ error }));
      },
      onStuck: () => {
        update(id, () => ({ isStuck: true }));
      },
    });
    setConnection(id, connection);
    // Su origen es opaco: no hay otro destino que se pueda indicar.
    frame.current?.contentWindow?.postMessage('grafo', '*', [port2]);
    connection.setTheme(themeCss());
    connection.setActive(useAppStore.getState().note?.path ?? null);
  };

  return (
    <iframe
      ref={frame}
      title={title}
      // Sin `allow-same-origin`: no comparte nada con Grafo ni con otros plugins.
      sandbox="allow-scripts"
      src={`${PLUGIN_SCHEME}://${id}/`}
      hidden={isHidden}
      onLoad={connect}
    />
  );
}

/** Un botón en la barra lateral por cada vista. */
export function PluginViewButtons() {
  const plugins = usePluginStore((state) => state.plugins);
  const running = usePluginStore((state) => state.running);
  const sidebar = useAppStore((state) => state.sidebar);
  const { showSidebar } = useAppStore.getState();
  return plugins.flatMap(({ id }) =>
    (running[id]?.isStuck === false ? running[id].views : []).map((view) => {
      const target = viewId(id, view.id);
      return (
        <button
          key={target}
          type="button"
          className="icon-button"
          aria-label={view.name}
          title={view.name}
          aria-pressed={sidebar === target}
          onClick={() => {
            showSidebar(target);
          }}
        >
          <PluginIcon />
        </button>
      );
    }),
  );
}
