import { useMemo, useRef, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import { moveBookmark, type Bookmark } from '../../shared/organization';
import { baseNameOf, noteNameOf } from '../../shared/paths';
import { documentsOf } from '../../shared/tree';
import { wantsNewTab } from './commands';
import { CloseIcon, FolderIcon } from './icons';
import { useAppStore } from './store';

export function BookmarksPanel({ messages }: { messages: Messages }) {
  const bookmarks = useAppStore((state) => state.organization.bookmarks);
  const vault = useAppStore((state) => state.vault);
  const { changeOrganization, openNote, revealFolder } = useAppStore.getState();
  const dragged = useRef<number | null>(null);
  /** Posición en la que caería lo que se arrastra. */
  const [drop, setDrop] = useState<number | null>(null);
  const existing = useMemo(
    () =>
      new Set([
        ...(vault ? [...documentsOf(vault).map(({ path }) => path), ...vault.folders] : []),
      ]),
    [vault],
  );

  const move = (from: number, to: number): void => {
    changeOrganization({ bookmarks: moveBookmark(bookmarks, from, to) });
  };
  const open = ({ kind, path }: Bookmark, inNewTab: boolean): void => {
    if (kind === 'note') void openNote(path, inNewTab);
    else revealFolder(path);
  };

  return (
    <section className="side-list" aria-label={messages.bookmarks}>
      {bookmarks.length === 0 && <p className="muted">{messages.noBookmarks}</p>}
      <ul>
        {bookmarks.map((bookmark, index) => {
          const { kind, path } = bookmark;
          const isMissing = !existing.has(path);
          const name = kind === 'note' ? noteNameOf(path) : baseNameOf(path);
          const classes = ['side-row'];
          if (drop === index) classes.push('drop-before');
          if (drop === index + 1 && index === bookmarks.length - 1) classes.push('drop-after');
          return (
            <li
              key={path}
              className={classes.join(' ')}
              draggable
              onDragStart={(event) => {
                dragged.current = index;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', name);
              }}
              onDragOver={(event) => {
                if (dragged.current === null) return;
                event.preventDefault();
                const { top, height } = event.currentTarget.getBoundingClientRect();
                setDrop(event.clientY < top + height / 2 ? index : index + 1);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged.current !== null && drop !== null) move(dragged.current, drop);
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDrop(null);
              }}
            >
              <button
                type="button"
                className={isMissing ? 'side-item missing' : 'side-item'}
                title={isMissing ? messages.bookmarkMissing(path) : path}
                disabled={isMissing}
                onClick={(event) => {
                  open(bookmark, wantsNewTab(event));
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) open(bookmark, true);
                }}
                onKeyDown={(event) => {
                  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                  if (!event.altKey || step === undefined) return;
                  event.preventDefault();
                  const target = index + step;
                  if (target < 0 || target >= bookmarks.length) return;
                  move(index, step === 1 ? target + 1 : target);
                }}
              >
                {kind === 'folder' && <FolderIcon />}
                <span>{name}</span>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={messages.removeBookmark(name)}
                title={messages.removeBookmark(name)}
                onClick={() => {
                  changeOrganization({
                    bookmarks: bookmarks.filter((_bookmark, at) => at !== index),
                  });
                }}
              >
                <CloseIcon />
              </button>
            </li>
          );
        })}
      </ul>
      {bookmarks.length > 1 && <p className="muted">{messages.bookmarksHint}</p>}
    </section>
  );
}
