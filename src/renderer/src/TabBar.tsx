import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import type { Messages } from '../../shared/i18n';
import { entryOf, type Group, type Tab } from '../../shared/layout';
import { noteNameOf } from '../../shared/paths';
import { CommandButton } from './CommandButton';
import { CloseIcon, PlusIcon } from './icons';
import { useAppStore } from './store';

interface Props {
  group: Group;
  dragged: string | null;
  onDrag: (tab: string | null) => void;
  messages: Messages;
}

export function TabBar({ group, dragged, onDrag, messages }: Props) {
  const notes = useAppStore((state) => state.notes);
  const { showTab, closeTab, moveTab } = useAppStore.getState();
  const list = useRef<HTMLDivElement>(null);
  /** Pestaña delante de la que caería la arrastrada. */
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  // Con muchas pestañas, la activa puede quedar fuera de la vista.
  useEffect(() => {
    list.current
      ?.querySelector('.tab.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [group.active, group.tabs.length]);

  const nameOf = (tab: Tab): string => {
    if (tab.graph !== null) return messages.graphs[tab.graph];
    const entry = entryOf(tab);
    return entry ? noteNameOf(entry.path) : messages.emptyTab;
  };

  const problemOf = (tab: Tab): string | null => {
    const note = notes.get(entryOf(tab)?.path ?? '');
    if (note?.conflict) return messages.conflictChanged;
    return note?.status === 'failed' ? messages.saveFailed : null;
  };

  const onKeyDown = (event: KeyboardEvent, tab: Tab): void => {
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const index = buttons.findIndex((button) => button === event.target);
    if (event.key === 'ArrowLeft') buttons[index - 1]?.focus();
    else if (event.key === 'ArrowRight') buttons[index + 1]?.focus();
    else if (event.key === 'Delete') void closeTab(tab.id);
    else return;
    event.preventDefault();
  };

  const indexAt = (event: DragEvent): number => {
    const tabs = [...(list.current?.children ?? [])];
    const next = tabs.findIndex((element) => {
      const { left, width } = element.getBoundingClientRect();
      return event.clientX < left + width / 2;
    });
    return next === -1 ? tabs.length : next;
  };

  return (
    <div
      className="tab-bar"
      onDragOver={(event) => {
        if (dragged === null) return;
        event.preventDefault();
        setDropIndex(indexAt(event));
      }}
      onDragLeave={(event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) setDropIndex(null);
      }}
      onDrop={(event) => {
        if (dragged === null) return;
        event.preventDefault();
        setDropIndex(null);
        onDrag(null);
        void moveTab(dragged, group.id, indexAt(event));
      }}
    >
      <div
        className="tabs"
        role="tablist"
        aria-label={messages.tabs}
        ref={list}
        onWheel={(event) => {
          // La rueda normal también recorre las pestañas, que solo se desplazan en horizontal.
          if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {group.tabs.map((tab, index) => {
          const name = nameOf(tab);
          const problem = problemOf(tab);
          const isActive = tab.id === group.active;
          const classes = ['tab'];
          if (isActive) classes.push('active');
          if (dropIndex === index) classes.push('drop-before');
          if (dropIndex === group.tabs.length && index === dropIndex - 1) {
            classes.push('drop-after');
          }
          return (
            <div
              key={tab.id}
              className={classes.join(' ')}
              role="presentation"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', name);
                // Chromium cancela el arrastre si la página cambia en este mismo momento.
                setTimeout(onDrag, 0, tab.id);
              }}
              onDragEnd={() => {
                setDropIndex(null);
                onDrag(null);
              }}
              onMouseDown={(event) => {
                // El botón central activaría el desplazamiento automático.
                if (event.button === 1) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (event.button === 1) void closeTab(tab.id);
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={entryOf(tab)?.path ?? name}
                onClick={() => void showTab(tab.id)}
                onKeyDown={(event) => {
                  onKeyDown(event, tab);
                }}
              >
                {name}
              </button>
              {problem !== null && (
                <span className="problem" role="img" aria-label={problem} title={problem}>
                  !
                </span>
              )}
              <button
                type="button"
                className="close"
                tabIndex={isActive ? 0 : -1}
                aria-label={messages.closeNamedTab(name)}
                title={messages.closeNamedTab(name)}
                onClick={() => void closeTab(tab.id)}
              >
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      <CommandButton id="new-tab" messages={messages}>
        <PlusIcon />
      </CommandButton>
    </div>
  );
}
