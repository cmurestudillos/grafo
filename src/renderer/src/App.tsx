import { useEffect } from 'react';
import { messagesFor, type Messages } from '../../shared/i18n';
import { noteNameOf } from '../../shared/paths';
import { listenToShortcuts, runCommand } from './commands';
import { CloseIcon } from './icons';
import { OrganizationSettings } from './OrganizationSettings';
import { Palette } from './Palette';
import { HistoryView } from './HistoryView';
import { SettingsDialog } from './settings/SettingsDialog';
import { useAppStore, type Notice } from './store';
import { TitleStrip } from './TitleStrip';
import { VaultView } from './VaultView';
import { WelcomeView } from './WelcomeView';
import { styleWindowButtons } from './windowButtons';

export function App() {
  const settings = useAppStore((state) => state.settings);
  const vault = useAppStore((state) => state.vault);
  const error = useAppStore((state) => state.error);
  const loadSettings = useAppStore((state) => state.loadSettings);
  const notice = useAppStore((state) => state.notice);
  const connect = useAppStore((state) => state.connect);
  const dismissNotice = useAppStore((state) => state.dismissNotice);
  const dismissError = useAppStore((state) => state.dismissError);
  const palette = useAppStore((state) => state.palette);
  const isConfiguring = useAppStore((state) => state.isConfiguring);
  const settingsView = useAppStore((state) => state.settingsView);
  const history = useAppStore((state) => state.history);
  const language = settings?.language;

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => connect(), [connect]);

  useEffect(() => listenToShortcuts(), []);

  useEffect(() => styleWindowButtons(), [settings?.css, settings?.isCssEnabled]);

  useEffect(() => {
    if (language) document.documentElement.lang = language;
  }, [language]);

  if (settings === null) return null;
  const messages = messagesFor(settings.language);

  return (
    <div className="app">
      {settings.isCssEnabled && settings.css !== '' && <style>{settings.css}</style>}
      {error && (
        <div className="notice" role="alert">
          <span>{messages.errors[error]}</span>
          <button
            type="button"
            className="icon-button"
            aria-label={messages.dismiss}
            onClick={dismissError}
          >
            <CloseIcon />
          </button>
        </div>
      )}
      {notice && (
        <div className="notice info" role="status">
          <span>{noticeText(notice, messages)}</span>
          {notice.kind === 'links-updated' && notice.move.undoId !== null && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                runCommand('undo-move');
              }}
            >
              {messages.undo}
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label={messages.dismiss}
            onClick={dismissNotice}
          >
            <CloseIcon />
          </button>
        </div>
      )}
      {vault ? (
        <VaultView vault={vault} messages={messages} />
      ) : (
        <>
          <TitleStrip messages={messages} />
          <WelcomeView settings={settings} messages={messages} />
        </>
      )}
      {settingsView && (
        <SettingsDialog view={settingsView} settings={settings} messages={messages} />
      )}
      {history && <HistoryView initial={history.path} messages={messages} />}
      {isConfiguring && <OrganizationSettings messages={messages} />}
      {palette && (
        <Palette
          key={palette.mode}
          mode={palette.mode}
          target={palette.target}
          messages={messages}
        />
      )}
    </div>
  );
}

const MAX_NAMES = 5;

function namesIn(paths: readonly string[], messages: Messages): string {
  const names = paths.slice(0, MAX_NAMES).map(noteNameOf).join(', ');
  const rest = paths.length - MAX_NAMES;
  return rest > 0 ? `${names} ${messages.andMore(rest)}` : names;
}

function noticeText(notice: Notice, messages: Messages): string {
  const { kind, name } = notice;
  switch (kind) {
    case 'links-updated':
    case 'move-undone': {
      const { updated, skipped, kept } = notice.move;
      return [
        kind === 'move-undone' && messages.moveUndone(name),
        kind === 'links-updated' && updated > 0 && messages.linksUpdated(updated),
        skipped.length > 0 && messages.linksSkipped(namesIn(skipped, messages)),
        kept.length > 0 && messages.editsKept(namesIn(kept, messages)),
      ]
        .filter(Boolean)
        .join(' ');
    }
    case 'plugin':
      return `${name}: ${notice.text}`;
    case 'copy-saved':
      return messages.savedAsCopy(name);
    case 'links-not-updated':
      return messages.linksNotUpdated(name);
    case 'broken-link':
      return messages.brokenLink(name);
    case 'attachment-folder':
      return messages.attachmentFolderSet(name);
    case 'properties-skipped':
      return messages.propertiesSkipped;
  }
}
