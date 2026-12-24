import { useEffect, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import { activeTab, entryOf } from '../../shared/layout';
import { parseNote, type Heading } from '../../shared/parser';
import type { NoteState } from './noteSession';
import { onOpen } from './openClicks';
import { useAppStore } from './store';

interface Props {
  note: NoteState;
  messages: Messages;
}

/** Encabezados de la nota activa, con el de la parte que se ve marcado. */
export function OutlinePanel({ note, messages }: Props) {
  const headings = useHeadings(note);
  const line = useAppStore(({ layout }) => entryOf(activeTab(layout))?.line ?? 1);
  const { openNoteAt } = useAppStore.getState();
  const current = headings.findLastIndex((heading) => heading.line <= line);
  const top = Math.min(...headings.map(({ level }) => level));

  return (
    <aside className="links-panel outline" aria-label={messages.outline}>
      {headings.length === 0 && <p className="muted">{messages.noHeadings}</p>}
      <ul>
        {headings.map((heading, index) => (
          <li key={heading.line} style={{ paddingLeft: (heading.level - top) * 14 }}>
            <button
              type="button"
              className="outgoing"
              aria-current={index === current ? 'location' : undefined}
              {...onOpen((inNewTab) => openNoteAt(note.path, heading.line, inNewTab))}
            >
              {heading.text || messages.emptyHeading}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** Se ponen al día al guardar: interpretar la nota en cada tecla la haría ir a saltos. */
function useHeadings(note: NoteState): Heading[] {
  const [headings, setHeadings] = useState<Heading[]>([]);
  useEffect(() => {
    if (note.status === 'dirty' || note.status === 'saving') return;
    const next = parseNote(useAppStore.getState().textOf(note.path)).headings;
    setHeadings((previous) =>
      JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
    );
  }, [note]);
  return headings;
}
