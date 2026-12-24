import type { Messages } from '../../shared/i18n';
import { canTravel, type HistoryEntry, type Tab } from '../../shared/layout';
import { noteNameOf } from '../../shared/paths';
import { EDITOR_MODES } from '../../shared/types';
import { runCommand } from './commands';
import { CommandButton } from './CommandButton';
import { BackIcon, ForwardIcon, LinksIcon } from './icons';
import { Editor } from './Editor';
import type { NoteState } from './noteSession';
import { useAppStore } from './store';

interface Props {
  note: NoteState;
  messages: Messages;
}

interface PaneProps extends Props {
  tab: Tab;
  entry: HistoryEntry;
  isFocused: boolean;
}

export function NotePane({ tab, entry, note, isFocused, messages }: PaneProps) {
  const { mode } = tab;
  const jump = useAppStore(({ jump: to }) => (to?.entry === entry.id ? to.to : null));
  const isPanelOpen = useAppStore(
    ({ settings, panel }) => settings?.linksPanel === true && panel === 'links',
  );
  const name = noteNameOf(note.path);

  return (
    <section className="note">
      <header>
        <CommandButton id="go-back" messages={messages} isEnabled={canTravel(tab, -1)}>
          <BackIcon />
        </CommandButton>
        <CommandButton id="go-forward" messages={messages} isEnabled={canTravel(tab, 1)}>
          <ForwardIcon />
        </CommandButton>
        <h2>{name}</h2>
        <small role="status">{messages.saveStatus[note.status]}</small>
        <div className="modes" role="group" aria-label={messages.editorMode}>
          {EDITOR_MODES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === mode}
              onClick={() => {
                runCommand(`mode-${option}`);
              }}
            >
              {messages.editorModes[option]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={messages.linksPanel}
          title={messages.linksPanel}
          aria-pressed={isPanelOpen}
          onClick={() => {
            runCommand('toggle-links');
          }}
        >
          <LinksIcon />
        </button>
      </header>
      <SaveProblem note={note} messages={messages} />
      <Editor
        entry={entry.id}
        line={entry.line}
        text={note.text}
        revision={note.revision}
        label={messages.editorLabel(name)}
        completionsLabel={messages.completions}
        path={note.path}
        mode={mode}
        jump={jump}
        isFocused={isFocused}
      />
    </section>
  );
}

export function SaveProblem({ note: { path, conflict, status }, messages }: Props) {
  const { resolveConflict, retrySave, discardChanges } = useAppStore.getState();

  if (conflict) {
    const isDeleted = conflict.disk === null;
    return (
      <div className="conflict" role="alert">
        <p>{isDeleted ? messages.conflictDeleted : messages.conflictChanged}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => void resolveConflict(path, 'mine')}
        >
          {isDeleted ? messages.restoreNote : messages.keepMine}
        </button>
        {!isDeleted && (
          <button
            type="button"
            className="secondary"
            onClick={() => void resolveConflict(path, 'copy')}
          >
            {messages.saveMineAsCopy}
          </button>
        )}
        <button
          type="button"
          className="secondary"
          onClick={() => void resolveConflict(path, 'disk')}
        >
          {isDeleted ? messages.discardMine : messages.loadDisk}
        </button>
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div className="conflict" role="alert">
        <p>{messages.saveFailed}</p>
        <button type="button" className="secondary" onClick={() => void retrySave(path)}>
          {messages.retry}
        </button>
        <button type="button" className="secondary" onClick={() => void discardChanges(path)}>
          {messages.discardMine}
        </button>
      </div>
    );
  }
  return null;
}
