import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import type { Messages } from '../../../shared/i18n';
import { canTravel, type HistoryEntry, type Tab } from '../../../shared/layout';
import { noteNameOf } from '../../../shared/paths';
import { CommandButton } from '../CommandButton';
import { BackIcon, ForwardIcon } from '../icons';
import { SaveProblem } from '../NotePane';
import type { NoteState } from '../noteSession';
import { useAppStore } from '../store';
import { CanvasBoard } from './CanvasBoard';
import { historyOf } from './history';

interface Props {
  tab: Tab;
  entry: HistoryEntry;
  note: NoteState;
  isFocused: boolean;
  messages: Messages;
}

export default function CanvasPane({ tab, entry, note, isFocused, messages }: Props) {
  const { path, revision } = note;
  const { textOf } = useAppStore.getState();
  const vault = useAppStore((state) => state.vault?.path);
  const history = useMemo(
    () => historyOf(JSON.stringify([vault, path]), textOf(path)),
    [vault, path, textOf],
  );
  const { document } = useSyncExternalStore(history.subscribe, () => history.state);
  const focusRequested = useAppStore((state) => state.focusRequested);

  // Tras un cambio en el disco. Si lo ha hecho este canvas, el texto es el mismo.
  useLayoutEffect(() => {
    history.load(textOf(path));
  }, [history, path, revision, textOf]);

  useEffect(() => {
    // Sin tablero no hay nada que enfocar, y la petición no debe quedarse esperando.
    if (focusRequested && isFocused && document === null) useAppStore.getState().noteFocused();
  }, [focusRequested, isFocused, document]);

  return (
    <section className="note canvas">
      <header>
        <CommandButton id="go-back" messages={messages} isEnabled={canTravel(tab, -1)}>
          <BackIcon />
        </CommandButton>
        <CommandButton id="go-forward" messages={messages} isEnabled={canTravel(tab, 1)}>
          <ForwardIcon />
        </CommandButton>
        <h2>{noteNameOf(path)}</h2>
        <small role="status">{messages.saveStatus[note.status]}</small>
      </header>
      <SaveProblem note={note} messages={messages} />
      {document === null ? (
        <div className="canvas-damaged">
          <p className="warning" role="alert">
            {messages.canvas.damaged}
          </p>
          <pre>{textOf(path)}</pre>
        </div>
      ) : (
        <CanvasBoard
          entry={entry.id}
          path={path}
          data={document.data}
          history={history}
          isFocused={isFocused}
          messages={messages}
        />
      )}
    </section>
  );
}
