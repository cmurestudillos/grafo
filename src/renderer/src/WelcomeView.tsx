import type { Messages } from '../../shared/i18n';
import { isLanguage } from '../../shared/ipc';
import type { AppSettings } from '../../shared/types';
import { runCommand } from './commands';
import { CloseIcon, FolderIcon, LogoMark, NewVaultIcon } from './icons';
import { useAppStore } from './store';

interface Props {
  settings: AppSettings;
  messages: Messages;
}

export function WelcomeView({ settings, messages }: Props) {
  const busy = useAppStore((state) => state.busy);
  const { openRecent, forgetRecent, setLanguage } = useAppStore.getState();

  return (
    <main className="welcome" aria-busy={busy}>
      <header className="brand">
        <LogoMark />
        <h1>Grafo</h1>
        <p>{messages.tagline}</p>
      </header>

      <section className="actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            runCommand('open-vault');
          }}
        >
          <FolderIcon />
          <span>
            <strong>{messages.openVault}</strong>
            <small>{messages.openVaultHint}</small>
          </span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            runCommand('create-vault');
          }}
        >
          <NewVaultIcon />
          <span>
            <strong>{messages.createVault}</strong>
            <small>{messages.createVaultHint}</small>
          </span>
        </button>
      </section>

      <section className="recents">
        <h2>{messages.recentVaults}</h2>
        {settings.recentVaults.length === 0 ? (
          <p className="muted">{messages.noRecentVaults}</p>
        ) : (
          <ul>
            {settings.recentVaults.map((recent) => (
              <li key={recent.path}>
                <button
                  type="button"
                  className="recent"
                  disabled={busy}
                  onClick={() => void openRecent(recent.path)}
                >
                  <strong>{recent.name}</strong>
                  <small>{recent.path}</small>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  disabled={busy}
                  aria-label={messages.forgetVault(recent.name)}
                  onClick={() => void forgetRecent(recent.path)}
                >
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer>
        <span role="status">{busy && messages.loading}</span>
        <label>
          {messages.language}
          <select
            value={settings.language}
            onChange={(event) => {
              const language = event.target.value;
              if (isLanguage(language)) void setLanguage(language);
            }}
          >
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
        </label>
      </footer>
    </main>
  );
}
