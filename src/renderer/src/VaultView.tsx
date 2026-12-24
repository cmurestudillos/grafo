import type { Messages } from '../../shared/i18n';
import type { IndexStatus, OpenedVault } from '../../shared/types';
import { FileTree } from './FileTree';
import { runCommand } from './commands';
import { CommandButton } from './CommandButton';
import { FilesIcon, NewFolderIcon, NewNoteIcon, RebuildIcon, SearchIcon } from './icons';
import { LinksPanel } from './LinksPanel';
import { NotePane } from './NotePane';
import { SearchPanel } from './SearchPanel';
import { useAppStore } from './store';

interface Props {
  vault: OpenedVault;
  messages: Messages;
}

export function VaultView({ vault, messages }: Props) {
  const note = useAppStore((state) => state.note);
  const noteId = useAppStore((state) => state.noteId);
  const indexStatus = useAppStore((state) => state.indexStatus);
  const isPanelOpen = useAppStore((state) => state.settings?.linksPanel ?? false);
  const sidebar = useAppStore((state) => state.sidebar);

  return (
    <main className={note && isPanelOpen ? 'vault with-links' : 'vault'}>
      <aside className="sidebar">
        <header>
          <h1 title={vault.path}>{vault.name}</h1>
          <CommandButton id="new-note" messages={messages}>
            <NewNoteIcon />
          </CommandButton>
          <CommandButton id="new-folder" messages={messages}>
            <NewFolderIcon />
          </CommandButton>
          {sidebar === 'files' ? (
            <CommandButton id="search" messages={messages}>
              <SearchIcon />
            </CommandButton>
          ) : (
            <CommandButton id="show-files" messages={messages}>
              <FilesIcon />
            </CommandButton>
          )}
        </header>
        {vault.unreadableFolders.length > 0 && (
          <p className="warning" title={vault.unreadableFolders.join('\n')}>
            {messages.unreadableFolders(vault.unreadableFolders.length)}
          </p>
        )}
        {sidebar === 'search' ? (
          <SearchPanel messages={messages} />
        ) : (
          <>
            {vault.notes.length === 0 && <p className="muted empty">{messages.emptyVault}</p>}
            <FileTree listing={vault} messages={messages} />
          </>
        )}
        <div className="index-status">
          <small>{indexStatus && indexText(indexStatus, messages)}</small>
          <CommandButton id="rebuild-index" messages={messages}>
            <RebuildIcon />
          </CommandButton>
        </div>
        <footer>
          <small>{messages.noteCount(vault.notes.length)}</small>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              runCommand('close-vault');
            }}
          >
            {messages.closeVault}
          </button>
        </footer>
      </aside>
      {note ? (
        <NotePane key={noteId} note={note} messages={messages} />
      ) : (
        <p className="no-note">{messages.noOpenNote}</p>
      )}
      {note && isPanelOpen && <LinksPanel key={note.path} path={note.path} messages={messages} />}
    </main>
  );
}

function indexText(status: IndexStatus, messages: Messages): string {
  switch (status.state) {
    case 'indexing':
      return messages.indexing(status.done, status.total);
    case 'ready':
      return messages.indexStats(status.stats);
    case 'failed':
      return messages.indexFailed;
  }
}
