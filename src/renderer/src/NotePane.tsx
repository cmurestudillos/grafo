import type { Messages } from '../../shared/i18n';
import { noteNameOf } from '../../shared/paths';
import { Editor } from './Editor';
import type { NoteState } from './noteSession';
import { useAppStore } from './store';

interface Props {
  note: NoteState;
  messages: Messages;
}

export function NotePane({ note, messages }: Props) {
  const { editNote } = useAppStore.getState();
  const name = noteNameOf(note.path);

  return (
    <section className="note">
      <header>
        <h2>{name}</h2>
        <small role="status">{messages.saveStatus[note.status]}</small>
      </header>
      <SaveProblem note={note} messages={messages} />
      <Editor
        text={note.text}
        revision={note.revision}
        label={messages.editorLabel(name)}
        onEdit={editNote}
      />
    </section>
  );
}

function SaveProblem({ note: { conflict, status }, messages }: Props) {
  const { resolveConflict, retrySave, discardChanges } = useAppStore.getState();

  if (conflict) {
    const isDeleted = conflict.disk === null;
    return (
      <div className="conflict" role="alert">
        <p>{isDeleted ? messages.conflictDeleted : messages.conflictChanged}</p>
        <button type="button" className="secondary" onClick={() => void resolveConflict('mine')}>
          {isDeleted ? messages.restoreNote : messages.keepMine}
        </button>
        {!isDeleted && (
          <button type="button" className="secondary" onClick={() => void resolveConflict('copy')}>
            {messages.saveMineAsCopy}
          </button>
        )}
        <button type="button" className="secondary" onClick={() => void resolveConflict('disk')}>
          {isDeleted ? messages.discardMine : messages.loadDisk}
        </button>
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div className="conflict" role="alert">
        <p>{messages.saveFailed}</p>
        <button type="button" className="secondary" onClick={() => void retrySave()}>
          {messages.retry}
        </button>
        <button type="button" className="secondary" onClick={() => void discardChanges()}>
          {messages.discardMine}
        </button>
      </div>
    );
  }
  return null;
}
