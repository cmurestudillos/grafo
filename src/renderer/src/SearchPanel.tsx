import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ErrorCode } from '../../shared/errors';
import type { Messages } from '../../shared/i18n';
import { noteNameOf, parentOf } from '../../shared/paths';
import { parseQuery } from '../../shared/search/query';
import type { FoundNote, SearchResults } from '../../shared/types';
import { onOpen } from './openClicks';
import { useAppStore } from './store';

const DELAY_MS = 150;

interface Props {
  messages: Messages;
}

export function SearchPanel({ messages }: Props) {
  const text = useAppStore((state) => state.searchText);
  const request = useAppStore((state) => state.searchRequest);
  const { setSearchText } = useAppStore.getState();
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const query = useMemo(() => parseQuery(text), [text]);
  const canSearch = query.alternatives.length > 0 && query.invalidRegex === null;
  const { results, error } = useSearch(canSearch ? text : null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [request]);

  /** Con las flechas se pasa del campo a los resultados y de uno a otro. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    const buttons = [...(panel.current?.querySelectorAll<HTMLElement>('ul button') ?? [])];
    const current = buttons.findIndex((button) => button === document.activeElement);
    if (event.key === 'ArrowDown') buttons[current + 1]?.focus();
    else if (event.key === 'ArrowUp' && current !== -1) {
      (buttons[current - 1] ?? input.current)?.focus();
    } else if (event.key === 'Enter' && event.target === input.current) buttons[0]?.click();
    else return;
    event.preventDefault();
  };

  return (
    <section ref={panel} className="search" aria-label={messages.search} onKeyDown={onKeyDown}>
      <input
        ref={input}
        type="search"
        aria-label={messages.search}
        placeholder={messages.searchPlaceholder}
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setSearchText(event.target.value);
        }}
      />
      {query.invalidRegex !== null && (
        <p className="warning" role="alert">
          {messages.invalidRegex(query.invalidRegex)}
        </p>
      )}
      {canSearch && error && (
        <p className="warning" role="alert">
          {messages.errors[error]}
        </p>
      )}
      {canSearch && !error && results && (
        <p className="muted" role="status">
          {results.notes.length === 0
            ? messages.noResults
            : messages.searchCount(results.notes.length, results.isTruncated)}
        </p>
      )}
      <div>
        {text.trim() === '' && (
          <dl>
            {messages.searchHelp.map(([example, meaning]) => (
              <div key={example}>
                <dt>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchText(example);
                      input.current?.focus();
                    }}
                  >
                    {example}
                  </button>
                </dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        )}
        {canSearch && !error && (
          <ul>
            {results?.notes.map((note) => (
              <Result key={note.path} note={note} messages={messages} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Result({ note, messages }: Props & { note: FoundNote }) {
  const { openNote, openNoteAt } = useAppStore.getState();
  return (
    <li>
      <button
        type="button"
        className="found"
        title={note.path}
        {...onOpen((inNewTab) => openNote(note.path, inNewTab))}
      >
        {noteNameOf(note.path)} <small>{parentOf(note.path)}</small>
      </button>
      {note.excerpts.map(({ line, before, match, after }) => (
        <button
          key={line}
          type="button"
          className="context"
          {...onOpen((inNewTab) => openNoteAt(note.path, line, inNewTab))}
        >
          {before}
          <mark>{match}</mark>
          {after}
        </button>
      ))}
      {note.hasMore && <small>{messages.moreLines}</small>}
    </li>
  );
}

interface Found {
  results: SearchResults | null;
  error: ErrorCode | null;
}

/** Busca al dejar de escribir y cada vez que el índice se pone al día. `null` no busca nada. */
function useSearch(text: string | null): Found {
  const indexStatus = useAppStore((state) => state.indexStatus);
  const revision = indexStatus?.state === 'indexing' ? null : indexStatus;
  const [found, setFound] = useState<Found>({ results: null, error: null });

  useEffect(() => {
    // Mientras se indexa faltan notas: se espera a que termine.
    if (text === null || revision === null) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      void window.grafo.invoke('search:notes', text).then((reply) => {
        if (!isCurrent) return;
        setFound(
          reply.ok ? { results: reply.value, error: null } : { results: null, error: reply.code },
        );
      });
    }, DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [text, revision]);

  return found;
}
