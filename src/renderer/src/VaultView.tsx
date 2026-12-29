import type { Messages } from '../../shared/i18n';
import type { IndexStatus, OpenedVault } from '../../shared/types';
import { BookmarksPanel } from './BookmarksPanel';
import { FileTree } from './FileTree';
import { runCommand } from './commands';
import { CommandButton } from './CommandButton';
import {
  BookmarkIcon,
  CalendarIcon,
  FilesIcon,
  GraphIcon,
  NewFolderIcon,
  NewNoteIcon,
  RebuildIcon,
  SearchIcon,
  TagIcon,
} from './icons';
import { LinksPanel } from './LinksPanel';
import { OutlinePanel } from './OutlinePanel';
import { PluginFrames, PluginViewButtons } from './plugins/PluginFrames';
import { SearchPanel } from './SearchPanel';
import { useAppStore } from './store';
import { TagsPanel } from './TagsPanel';
import { TitleStrip } from './TitleStrip';
import { Workspace } from './Workspace';

interface Props {
  vault: OpenedVault;
  messages: Messages;
}

export function VaultView({ vault, messages }: Props) {
  const note = useAppStore((state) => state.note);
  const indexStatus = useAppStore((state) => state.indexStatus);
  const isPanelOpen = useAppStore((state) => state.settings?.linksPanel ?? false);
  const sidebar = useAppStore((state) => state.sidebar);
  const panel = useAppStore((state) => state.panel);

  return (
    <main className={note && isPanelOpen ? 'vault with-links' : 'vault'}>
      <aside className="sidebar">
        <TitleStrip messages={messages} />
        <header>
          <h1 title={vault.path}>{vault.name}</h1>
          <CommandButton id="new-note" messages={messages}>
            <NewNoteIcon />
          </CommandButton>
          <CommandButton id="new-folder" messages={messages}>
            <NewFolderIcon />
          </CommandButton>
          <CommandButton id="open-daily" messages={messages}>
            <CalendarIcon />
          </CommandButton>
          <CommandButton id="open-graph" messages={messages}>
            <GraphIcon />
          </CommandButton>
        </header>
        <nav className="sidebar-views" aria-label={messages.sidebarViews}>
          <CommandButton id="show-files" messages={messages} isPressed={sidebar === 'files'}>
            <FilesIcon />
          </CommandButton>
          <CommandButton id="search" messages={messages} isPressed={sidebar === 'search'}>
            <SearchIcon />
          </CommandButton>
          <CommandButton id="show-tags" messages={messages} isPressed={sidebar === 'tags'}>
            <TagIcon />
          </CommandButton>
          <CommandButton
            id="show-bookmarks"
            messages={messages}
            isPressed={sidebar === 'bookmarks'}
          >
            <BookmarkIcon />
          </CommandButton>
          <PluginViewButtons />
        </nav>
        {vault.unreadableFolders.length > 0 && (
          <p className="warning" title={vault.unreadableFolders.join('\n')}>
            {messages.unreadableFolders(vault.unreadableFolders.length)}
          </p>
        )}
        {sidebar === 'search' && <SearchPanel messages={messages} />}
        {sidebar === 'tags' && <TagsPanel messages={messages} />}
        {sidebar === 'bookmarks' && <BookmarksPanel messages={messages} />}
        {sidebar === 'files' && (
          <>
            {vault.notes.length === 0 && <p className="muted empty">{messages.emptyVault}</p>}
            <FileTree listing={vault} messages={messages} />
          </>
        )}
        <PluginFrames />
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
      <Workspace messages={messages} />
      {note && isPanelOpen && (
        <div className="side-panel">
          <TitleStrip />
          <div className="modes" role="group" aria-label={messages.sidePanel}>
            {(['links', 'outline'] as const).map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={view === panel}
                onClick={() => {
                  if (view !== panel) runCommand(`toggle-${view}`);
                }}
              >
                {messages.panelViews[view]}
              </button>
            ))}
          </div>
          {panel === 'links' ? (
            <LinksPanel key={note.path} path={note.path} messages={messages} />
          ) : (
            <OutlinePanel key={note.path} note={note} messages={messages} />
          )}
        </div>
      )}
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
