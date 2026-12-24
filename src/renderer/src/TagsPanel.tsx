import { useEffect, useMemo, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import type { TagCount } from '../../shared/types';
import { ChevronIcon } from './icons';
import { useAppStore } from './store';

interface Node extends TagCount {
  name: string;
  children: Node[];
}

function treeOf(tags: readonly TagCount[]): Node[] {
  const roots: Node[] = [];
  const known = new Map<string, Node>();
  for (const tag of tags) {
    const cut = tag.tag.lastIndexOf('/');
    const node = { ...tag, name: tag.tag.slice(cut + 1), children: [] };
    known.set(tag.tag.toLowerCase(), node);
    // El padre siempre llega antes que lo que cuelga de él.
    const parent = known.get(tag.tag.slice(0, Math.max(0, cut)).toLowerCase());
    (cut === -1 || !parent ? roots : parent.children).push(node);
  }
  return roots;
}

export function TagsPanel({ messages }: { messages: Messages }) {
  const tags = useTags();
  const tree = useMemo(() => treeOf(tags ?? []), [tags]);
  return (
    <section className="side-list" aria-label={messages.tags}>
      {tags?.length === 0 && <p className="muted">{messages.noTags}</p>}
      <TagList nodes={tree} messages={messages} />
    </section>
  );
}

function TagList({ nodes, messages }: { nodes: readonly Node[]; messages: Messages }) {
  return (
    <ul>
      {nodes.map((node) => (
        <TagItem key={node.tag} node={node} messages={messages} />
      ))}
    </ul>
  );
}

function TagItem({ node, messages }: { node: Node; messages: Messages }) {
  const [isOpen, setIsOpen] = useState(false);
  const { setSearchText, showSearch } = useAppStore.getState();
  const hasChildren = node.children.length > 0;
  return (
    <li>
      <div className="side-row">
        {hasChildren ? (
          <button
            type="button"
            className="toggle"
            aria-expanded={isOpen}
            aria-label={messages.nestedTags(node.tag)}
            onClick={() => {
              setIsOpen(!isOpen);
            }}
          >
            <ChevronIcon />
          </button>
        ) : (
          <span className="toggle" />
        )}
        <button
          type="button"
          className="side-item"
          title={`#${node.tag}`}
          onClick={() => {
            setSearchText(`tag:${node.tag}`);
            showSearch();
          }}
        >
          <span>{node.name}</span>
          <small>{node.notes}</small>
        </button>
      </div>
      {hasChildren && isOpen && <TagList nodes={node.children} messages={messages} />}
    </li>
  );
}

/** Al día con el índice. `null` hasta la primera respuesta. */
function useTags(): TagCount[] | null {
  const indexStatus = useAppStore((state) => state.indexStatus);
  const revision = indexStatus?.state === 'ready' ? indexStatus : null;
  const [tags, setTags] = useState<TagCount[] | null>(null);
  useEffect(() => {
    if (revision === null) return;
    let isCurrent = true;
    void window.grafo.invoke('index:tags').then((reply) => {
      if (isCurrent && reply.ok) setTags(reply.value);
    });
    return () => {
      isCurrent = false;
    };
  }, [revision]);
  return tags;
}
