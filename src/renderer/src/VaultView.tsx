import type { Messages } from '../../shared/i18n';
import type { OpenedVault } from '../../shared/types';
import { useAppStore } from './store';

interface Props {
  vault: OpenedVault;
  messages: Messages;
}

export function VaultView({ vault, messages }: Props) {
  const closeVault = useAppStore((state) => state.closeVault);

  return (
    <main className="vault">
      <header>
        <div>
          <h1>{vault.name}</h1>
          <p className="muted">{messages.noteCount(vault.notes.length)}</p>
        </div>
        <button type="button" className="secondary" onClick={closeVault}>
          {messages.closeVault}
        </button>
      </header>
      {vault.unreadableFolders.length > 0 && (
        <p className="warning" title={vault.unreadableFolders.join('\n')}>
          {messages.unreadableFolders(vault.unreadableFolders.length)}
        </p>
      )}
      {vault.notes.length === 0 ? (
        <p className="muted">{messages.emptyVault}</p>
      ) : (
        <ul className="notes">
          {vault.notes.map((note) => (
            <li key={note.path}>
              <span>{note.name}</span>
              <small>{note.folder}</small>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
