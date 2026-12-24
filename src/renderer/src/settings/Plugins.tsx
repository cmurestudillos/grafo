import { useEffect } from 'react';
import type { Messages } from '../../../shared/i18n';
import type { PluginInfo } from '../../../shared/plugins';
import { usePluginStore } from '../plugins/runtime';
import { useAppStore } from '../store';

export function Plugins({ messages }: { messages: Messages }) {
  const hasVault = useAppStore((state) => state.vault !== null);
  const plugins = usePluginStore((state) => state.plugins);
  const { load } = usePluginStore.getState();

  useEffect(() => {
    if (hasVault) void load();
  }, [hasVault, load]);

  if (!hasVault) return <p className="muted">{messages.pluginsNoVault}</p>;
  return (
    <>
      <p className="muted">{messages.pluginsHelp}</p>
      <div>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            void window.grafo.invoke('plugins:open-folder').then((reply) => {
              if (!reply.ok) useAppStore.getState().reportError(reply.code);
            });
          }}
        >
          {messages.pluginsFolder}
        </button>{' '}
        <button type="button" className="secondary" onClick={() => void load()}>
          {messages.pluginsReload}
        </button>
      </div>
      {plugins.length === 0 && <p>{messages.pluginsNone}</p>}
      <ul className="plugins">
        {plugins.map((plugin) => (
          <Plugin key={plugin.id} plugin={plugin} messages={messages} />
        ))}
      </ul>
    </>
  );
}

function Plugin({ plugin, messages }: { plugin: PluginInfo; messages: Messages }) {
  const running = usePluginStore((store) => store.running[plugin.id]);
  const { enable, disable, restart } = usePluginStore.getState();
  const { id, name, version, description, permissions, state } = plugin;
  const isEnabled = state === 'enabled';
  return (
    <li aria-label={name}>
      <header>
        <strong>{name}</strong>
        <small>
          {version} · {id}
        </small>
        {running?.isStuck && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              restart(id);
            }}
          >
            {messages.pluginRestart(name)}
          </button>
        )}
        {state !== 'invalid' && (
          <button
            type="button"
            className="secondary"
            onClick={() => void (isEnabled ? disable(id) : enable(plugin))}
          >
            {isEnabled ? messages.pluginDisable(name) : messages.pluginEnable(name)}
          </button>
        )}
      </header>
      {description !== '' && <p>{description}</p>}
      {state === 'invalid' && <p className="warning">{messages.pluginInvalid}</p>}
      {state === 'changed' && <p className="warning">{messages.pluginChanged}</p>}
      {running?.isStuck && <p className="warning">{messages.pluginStopped}</p>}
      {running?.error != null && <p className="warning">{messages.pluginError(running.error)}</p>}
      {state !== 'invalid' &&
        (permissions.length === 0 ? (
          <p className="muted">{messages.pluginAsksNothing}</p>
        ) : (
          <>
            <p>{messages.pluginAsks}</p>
            <ul className="permissions">
              {permissions.map((permission) => (
                <li key={permission}>{messages.permissions[permission]}</li>
              ))}
            </ul>
          </>
        ))}
    </li>
  );
}
