import { useEffect } from 'react';
import { messagesFor, type Messages } from '../../shared/i18n';
import { CloseIcon } from './icons';
import { useAppStore, type Notice } from './store';
import { VaultView } from './VaultView';
import { WelcomeView } from './WelcomeView';

export function App() {
  const settings = useAppStore((state) => state.settings);
  const vault = useAppStore((state) => state.vault);
  const error = useAppStore((state) => state.error);
  const loadSettings = useAppStore((state) => state.loadSettings);
  const notice = useAppStore((state) => state.notice);
  const connect = useAppStore((state) => state.connect);
  const dismissNotice = useAppStore((state) => state.dismissNotice);
  const dismissError = useAppStore((state) => state.dismissError);
  const language = settings?.language;

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => connect(), [connect]);

  useEffect(() => {
    if (language) document.documentElement.lang = language;
  }, [language]);

  if (settings === null) return null;
  const messages = messagesFor(settings.language);

  return (
    <div className="app">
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
        <WelcomeView settings={settings} messages={messages} />
      )}
    </div>
  );
}

function noticeText({ kind, name }: Notice, messages: Messages): string {
  switch (kind) {
    case 'copy-saved':
      return messages.savedAsCopy(name);
    case 'links-not-updated':
      return messages.linksNotUpdated(name);
    case 'broken-link':
      return messages.brokenLink(name);
    case 'attachment-folder':
      return messages.attachmentFolderSet(name);
  }
}
