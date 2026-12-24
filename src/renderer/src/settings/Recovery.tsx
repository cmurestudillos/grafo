import { useState } from 'react';
import type { Messages } from '../../../shared/i18n';
import { SNAPSHOT_LIMITS, type SnapshotSettings } from '../../../shared/snapshots';
import type { AppSettings } from '../../../shared/types';
import { runCommand } from '../commands';
import { useAppStore } from '../store';

export function Recovery({ settings, messages }: { settings: AppSettings; messages: Messages }) {
  const { snapshots } = settings;
  const hasVault = useAppStore((state) => state.vault !== null);
  const [draft, setDraft] = useState({
    minutes: String(snapshots.minutes),
    days: String(snapshots.days),
  });

  /** Se guarda al salir del campo: a medio escribir, «30» pasa por «3». */
  const save = (name: keyof SnapshotSettings): void => {
    const value = Math.round(Number(draft[name]));
    const isValid = value >= 1 && value <= SNAPSHOT_LIMITS[name];
    setDraft({ ...draft, [name]: String(isValid ? value : snapshots[name]) });
    if (!isValid || value === snapshots[name]) return;
    void useAppStore.getState().changePreferences({ snapshots: { ...snapshots, [name]: value } });
  };

  const field = (name: keyof SnapshotSettings, label: string) => (
    <label>
      {label}
      <input
        type="number"
        min={1}
        max={SNAPSHOT_LIMITS[name]}
        value={draft[name]}
        onChange={(event) => {
          setDraft({ ...draft, [name]: event.target.value });
        }}
        onBlur={() => {
          save(name);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save(name);
        }}
      />
    </label>
  );

  return (
    <>
      <p className="muted">{messages.snapshotsHelp}</p>
      {field('minutes', messages.snapshotMinutes)}
      {field('days', messages.snapshotDays)}
      {Number(draft.days) < snapshots.days && (
        <p className="warning" role="status">
          {messages.snapshotsShorter}
        </p>
      )}
      <div>
        <button
          type="button"
          className="secondary"
          disabled={!hasVault}
          onClick={() => {
            runCommand('open-history');
          }}
        >
          {messages.commands['open-history']}
        </button>
      </div>
    </>
  );
}
