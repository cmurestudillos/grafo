import { useEffect, useState } from 'react';
import { foldForFuzzy } from '../../../shared/fuzzy';
import type { Messages } from '../../../shared/i18n';
import { isReserved, isShortcut, shortcutFrom, type Shortcuts } from '../../../shared/shortcuts';
import type { AppSettings } from '../../../shared/types';
import {
  CONFIGURABLE_COMMANDS,
  isMac,
  labelOf,
  pauseShortcuts,
  shortcutFor,
  shortcutName,
  type CommandId,
} from '../commands';
import { useAppStore } from '../store';

/** Lo que impide usar la combinación pulsada. */
type Problem =
  { kind: 'invalid' | 'reserved' } | { kind: 'taken'; by: CommandId; shortcut: string };

export function ShortcutSettings({
  settings,
  messages,
}: {
  settings: AppSettings;
  messages: Messages;
}) {
  const { shortcuts } = settings;
  const [filter, setFilter] = useState('');
  const [recording, setRecording] = useState<CommandId | null>(null);
  const [problem, setProblem] = useState<{ id: CommandId; problem: Problem } | null>(null);
  const current = (id: CommandId): string | null => shortcutFor(id, isMac(), shortcuts);

  const save = (next: Shortcuts): void => {
    setRecording(null);
    setProblem(null);
    void useAppStore.getState().changePreferences({ shortcuts: next });
  };
  const assign = (id: CommandId, shortcut: string | null, taken?: CommandId): void => {
    save({ ...shortcuts, ...(taken && { [taken]: null }), [id]: shortcut });
  };
  const restore = (id: CommandId): void => {
    const original = shortcutFor(id, isMac());
    const taken = CONFIGURABLE_COMMANDS.find(
      (other) => other !== id && original !== null && current(other) === original,
    );
    if (taken !== undefined && original !== null) {
      setProblem({ id, problem: { kind: 'taken', by: taken, shortcut: original } });
      return;
    }
    save(Object.fromEntries(Object.entries(shortcuts).filter(([key]) => key !== id)));
  };

  useEffect(() => {
    if (recording === null) return;
    pauseShortcuts(true);
    const onKeyDown = (event: KeyboardEvent): void => {
      // Tampoco debe llegar a la ventana: Esc la cerraría.
      event.preventDefault();
      event.stopPropagation();
      const isPlain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (isPlain && event.key === 'Escape') {
        setRecording(null);
        return;
      }
      if (isPlain && (event.key === 'Delete' || event.key === 'Backspace')) {
        assign(recording, null);
        return;
      }
      const shortcut = shortcutFrom(event, isMac());
      if (shortcut === null) return;
      const by = [...CONFIGURABLE_COMMANDS, 'toggle-css' as const].find(
        (id) => id !== recording && current(id) === shortcut,
      );
      if (!isShortcut(shortcut)) setProblem({ id: recording, problem: { kind: 'invalid' } });
      else if (isReserved(shortcut) || by === 'toggle-css') {
        setProblem({ id: recording, problem: { kind: 'reserved' } });
      } else if (by !== undefined) {
        setRecording(null);
        setProblem({ id: recording, problem: { kind: 'taken', by, shortcut } });
      } else assign(recording, shortcut);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      pauseShortcuts(false);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  });

  const query = foldForFuzzy(filter.trim());
  const shown = CONFIGURABLE_COMMANDS.filter((id) =>
    foldForFuzzy(labelOf(id, messages)).includes(query),
  );

  return (
    <>
      <p className="muted">{messages.shortcutsHelp}</p>
      <input
        aria-label={messages.shortcutsFilter}
        placeholder={messages.shortcutsFilter}
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
        }}
      />
      <ul className="shortcuts">
        {shown.map((id) => {
          const label = labelOf(id, messages);
          const found = problem?.id === id ? problem.problem : null;
          return (
            <li key={id}>
              <span>{label}</span>
              {Object.hasOwn(shortcuts, id) && (
                <button
                  type="button"
                  className="secondary"
                  aria-label={messages.restoreShortcut(label)}
                  title={messages.restoreShortcut(label)}
                  style={{ minWidth: 0 }}
                  onClick={() => {
                    restore(id);
                  }}
                >
                  ↺
                </button>
              )}
              <button
                type="button"
                className="secondary"
                aria-label={messages.changeShortcut(label)}
                onClick={() => {
                  setProblem(null);
                  setRecording(id);
                }}
                onBlur={() => {
                  setRecording(null);
                }}
              >
                {recording === id
                  ? messages.pressShortcut
                  : (shortcutName(current(id), messages) ?? messages.noShortcut)}
              </button>
              {found && (
                <p className="warning" role="alert">
                  {found.kind === 'invalid' && messages.shortcutInvalid}
                  {found.kind === 'reserved' && messages.shortcutReserved}
                  {found.kind === 'taken' && (
                    <>
                      {messages.shortcutTaken(labelOf(found.by, messages))}{' '}
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          assign(id, found.shortcut, found.by);
                        }}
                      >
                        {messages.useAnyway}
                      </button>
                    </>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div>
        <button
          type="button"
          className="secondary"
          disabled={Object.keys(shortcuts).length === 0}
          onClick={() => {
            save({});
          }}
        >
          {messages.restoreShortcuts}
        </button>
      </div>
    </>
  );
}
