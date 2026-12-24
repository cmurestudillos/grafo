import { useEffect, useState, type ReactNode } from 'react';
import type { Messages } from '../../shared/i18n';
import { noteNameOf } from '../../shared/paths';
import type { Excerpt, Mention, Mentions, NoteLinks } from '../../shared/types';
import { onOpen } from './openClicks';
import { useAppStore } from './store';

interface Props {
  path: string;
  messages: Messages;
}

/** Enlaces de la nota abierta. Se monta de nuevo con cada nota. */
export function LinksPanel({ path, messages }: Props) {
  const links = useNoteLinks(path);
  const { followLink } = useAppStore.getState();

  return (
    <aside className="links-panel" aria-label={messages.linksPanel}>
      <section aria-label={messages.backlinks}>
        <h3>
          {messages.backlinks}
          {links && <small>{links.backlinks.total}</small>}
        </h3>
        {links?.backlinks.total === 0 && <p className="muted">{messages.noBacklinks}</p>}
        <Excerpts items={links?.backlinks.items ?? []} />
        {links && links.backlinks.total > links.backlinks.items.length && (
          <p className="muted">{messages.moreNotShown}</p>
        )}
      </section>
      <section aria-label={messages.outgoingLinks}>
        <h3>
          {messages.outgoingLinks}
          {links && <small>{links.outgoing.length}</small>}
        </h3>
        {links?.outgoing.length === 0 && <p className="muted">{messages.noOutgoingLinks}</p>}
        <ul>
          {links?.outgoing.map(({ kind, target, path: destination }) => (
            <li key={destination ?? `${kind} ${target}`}>
              <button
                type="button"
                className={destination === null ? 'outgoing broken' : 'outgoing'}
                title={destination ?? messages.linkBroken}
                {...onOpen((inNewTab) =>
                  followLink(path, { kind, target, heading: null, block: null }, inNewTab),
                )}
              >
                {destination === null ? target : noteNameOf(destination)}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <MentionsSection path={path} messages={messages} />
    </aside>
  );
}

/** Al día con el índice. `null` hasta la primera respuesta. */
function useNoteLinks(path: string): NoteLinks | null {
  const indexStatus = useAppStore((state) => state.indexStatus);
  const revision = indexStatus?.state === 'ready' ? indexStatus : null;
  const [links, setLinks] = useState<NoteLinks | null>(null);

  useEffect(() => {
    if (revision === null) return;
    let isCurrent = true;
    void window.grafo.invoke('links:of', path).then((reply) => {
      if (isCurrent && reply.ok) setLinks(reply.value);
    });
    return () => {
      isCurrent = false;
    };
  }, [path, revision]);

  return links;
}

/** Buscar menciones lee toda la bóveda: solo se hace al abrir la sección. */
function MentionsSection({ path, messages }: Props) {
  const { linkMention } = useAppStore.getState();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState(0);
  const [mentions, setMentions] = useState<Mentions | null>(null);
  const [isLinking, setIsLinking] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    void window.grafo.invoke('links:mentions', path).then((reply) => {
      if (isCurrent && reply.ok) setMentions(reply.value);
    });
    return () => {
      isCurrent = false;
    };
  }, [isOpen, path, search]);

  const link = async (mention: Mention): Promise<void> => {
    setIsLinking(true);
    await linkMention(path, mention);
    // También si ha fallado: la nota ha cambiado y las posiciones ya no valen.
    setSearch((count) => count + 1);
    setIsLinking(false);
  };

  return (
    <section aria-label={messages.mentions}>
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => {
            setIsOpen(!isOpen);
          }}
        >
          {messages.mentions}
        </button>
        {isOpen && mentions && <small>{mentions.items.length}</small>}
      </h3>
      {isOpen && mentions === null && <p className="muted">{messages.searchingMentions}</p>}
      {isOpen && mentions?.items.length === 0 && <p className="muted">{messages.noMentions}</p>}
      {isOpen && (
        <Excerpts
          items={mentions?.items ?? []}
          action={(mention) => (
            <button
              type="button"
              className="secondary"
              disabled={isLinking}
              onClick={() => void link(mention)}
            >
              {messages.linkMention}
            </button>
          )}
        />
      )}
      {isOpen && mentions?.isTruncated && <p className="muted">{messages.moreNotShown}</p>}
    </section>
  );
}

function Excerpts<T extends Excerpt>({
  items,
  action,
}: {
  items: readonly T[];
  action?: (item: T) => ReactNode;
}) {
  const { openNoteAt } = useAppStore.getState();
  return (
    <ul>
      {items.map((item, index) => (
        <li key={`${item.path} ${item.start}`} className="excerpt">
          {items[index - 1]?.path !== item.path && (
            <strong title={item.path}>{noteNameOf(item.path)}</strong>
          )}
          <button
            type="button"
            className="context"
            {...onOpen((inNewTab) => openNoteAt(item.path, item.line, inNewTab))}
          >
            {item.before}
            <mark>{item.match}</mark>
            {item.after}
          </button>
          {action?.(item)}
        </li>
      ))}
    </ul>
  );
}
