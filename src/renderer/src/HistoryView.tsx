import { useEffect, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import { baseNameOf } from '../../shared/paths';
import type { HistoryFile, Version } from '../../shared/snapshots';
import { documentsOf } from '../../shared/tree';
import { Dialog } from './Dialog';
import { useAppStore } from './store';

/** Versiones anteriores de un archivo, también de los que ya no están. */
export function HistoryView({ initial, messages }: { initial: string | null; messages: Messages }) {
  const { closeHistory, restoreVersion, reportError } = useAppStore.getState();
  const vault = useAppStore((state) => state.vault);
  const language = useAppStore((state) => state.settings?.language ?? 'es');
  const [files, setFiles] = useState<HistoryFile[] | null>(null);
  const [path, setPath] = useState(initial);
  const [versions, setVersions] = useState<{ path: string; items: Version[] } | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [text, setText] = useState<{ path: string; at: number; text: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    void window.grafo.invoke('history:files').then((reply) => {
      if (!reply.ok) {
        reportError(reply.code);
        return;
      }
      setFiles(reply.value);
      setPath((current) => current ?? reply.value[0]?.path ?? null);
    });
  }, [reportError]);

  useEffect(() => {
    if (path === null) return;
    let isCurrent = true;
    void window.grafo.invoke('history:versions', path).then((reply) => {
      if (!isCurrent || !reply.ok) return;
      setVersions({ path, items: reply.value });
      setAt(reply.value[0]?.at ?? null);
    });
    return () => {
      isCurrent = false;
    };
  }, [path]);

  useEffect(() => {
    if (path === null || at === null || versions?.path !== path) return;
    let isCurrent = true;
    void window.grafo.invoke('history:read', path, at).then((reply) => {
      if (!isCurrent) return;
      if (reply.ok) setText({ path, at, text: reply.value });
      else reportError(reply.code);
    });
    return () => {
      isCurrent = false;
    };
  }, [path, at, versions, reportError]);

  if (files === null) return null;
  const existing = new Set(vault ? documentsOf(vault).map((file) => file.path) : []);
  const paths = files.map((file) => file.path);
  if (path !== null && !paths.includes(path)) paths.unshift(path);
  const groups = [
    { label: messages.historyExisting, items: paths.filter((item) => existing.has(item)) },
    { label: messages.historyDeleted, items: paths.filter((item) => !existing.has(item)) },
  ].filter(({ items }) => items.length > 0);
  const items = versions?.path === path ? versions.items : [];
  const shown = text !== null && text.path === path && text.at === at ? text : null;
  const dates = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Dialog title={messages.history} messages={messages} onClose={closeHistory}>
      {path === null ? (
        <p className="dialog-body muted">{messages.historyEmpty}</p>
      ) : (
        <>
          <div className="dialog-body" style={{ flex: 'none' }}>
            <label>
              {messages.historyFile}
              <select
                value={path}
                onChange={(event) => {
                  setPath(event.target.value);
                }}
              >
                {groups.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.items.map((item) => (
                      <option key={item} value={item} title={item}>
                        {item === baseNameOf(item) ? item : `${baseNameOf(item)} — ${item}`}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
          <div className="history">
            {versions?.path === path && items.length === 0 ? (
              <p className="dialog-body muted">{messages.historyNoVersions}</p>
            ) : (
              <>
                <ul aria-label={messages.versions}>
                  {items.map((version) => (
                    <li key={version.at}>
                      <button
                        type="button"
                        aria-pressed={version.at === at}
                        className={version.at === at ? 'secondary' : ''}
                        onClick={() => {
                          setAt(version.at);
                        }}
                      >
                        {messages.versionUntil(dates.format(version.at))}
                      </button>
                    </li>
                  ))}
                </ul>
                <pre tabIndex={0}>{shown?.text}</pre>
              </>
            )}
          </div>
          <footer>
            <p className="muted">{messages.restoreHelp}</p>
            <button
              type="button"
              className="secondary"
              disabled={shown === null || isRestoring}
              onClick={() => {
                if (!shown) return;
                setIsRestoring(true);
                void restoreVersion(shown.path, shown.at).then((isDone) => {
                  setIsRestoring(false);
                  if (isDone) closeHistory();
                });
              }}
            >
              {messages.restoreVersion}
            </button>
          </footer>
        </>
      )}
    </Dialog>
  );
}
