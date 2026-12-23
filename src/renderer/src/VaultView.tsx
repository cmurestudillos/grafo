import type { Messages } from '../../shared/i18n';
import type { OpenedVault } from '../../shared/types';
import { FileTree } from './FileTree';
import { NewFolderIcon, NewNoteIcon } from './icons';
import { NotePane } from './NotePane';
import { useAppStore } from './store';

interface Props {
  vault: OpenedVault;
  messages: Messages;
}

export function VaultView({ vault, messages }: Props) {
  const note = useAppStore((state) => state.note);
  const noteId = useAppStore((state) => state.noteId);
  const { closeVault, createEntry } = useAppStore.getState();

  return (
    <main className="vault">
      <aside className="sidebar">
        <header>
          <h1 title={vault.path}>{vault.name}</h1>
          <button
            type="button"
            className="icon-button"
            aria-label={messages.newNote}
            title={messages.newNote}
            onClick={() => void createEntry('note', '')}
          >
            <NewNoteIcon />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={messages.newFolder}
            title={messages.newFolder}
            onClick={() => void createEntry('folder', '')}
          >
            <NewFolderIcon />
          </button>
        </header>
        {vault.unreadableFolders.length > 0 && (
          <p className="warning" title={vault.unreadableFolders.join('\n')}>
            {messages.unreadableFolders(vault.unreadableFolders.length)}
          </p>
        )}
        {vault.notes.length === 0 && <p className="muted empty">{messages.emptyVault}</p>}
        <FileTree listing={vault} messages={messages} />
        <footer>
          <small>{messages.noteCount(vault.notes.length)}</small>
          <button type="button" className="secondary" onClick={() => void closeVault()}>
            {messages.closeVault}
          </button>
        </footer>
      </aside>
      {note ? (
        <NotePane key={noteId} note={note} messages={messages} />
      ) : (
        <p className="no-note">{messages.noOpenNote}</p>
      )}
    </main>
  );
}
