import type { Messages } from '../../../shared/i18n';
import type { AppSettings } from '../../../shared/types';
import { Dialog } from '../Dialog';
import { useAppStore, type SettingsView } from '../store';
import { Appearance } from './Appearance';
import { Plugins } from './Plugins';
import { Recovery } from './Recovery';
import { ShortcutSettings } from './ShortcutSettings';

const VIEWS: readonly SettingsView[] = ['appearance', 'shortcuts', 'recovery', 'plugins'];

interface Props {
  view: SettingsView;
  settings: AppSettings;
  messages: Messages;
}

export function SettingsDialog({ view, settings, messages }: Props) {
  const { openSettings } = useAppStore.getState();
  return (
    <Dialog
      title={messages.settingsTitle}
      messages={messages}
      onClose={() => {
        openSettings(null);
      }}
    >
      <div className="modes" role="group" aria-label={messages.settingsTitle}>
        {VIEWS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={item === view}
            onClick={() => {
              openSettings(item);
            }}
          >
            {messages.settingsViews[item]}
          </button>
        ))}
      </div>
      <div className="dialog-body">
        {view === 'appearance' && <Appearance settings={settings} messages={messages} />}
        {view === 'shortcuts' && <ShortcutSettings settings={settings} messages={messages} />}
        {view === 'recovery' && <Recovery settings={settings} messages={messages} />}
        {view === 'plugins' && <Plugins messages={messages} />}
      </div>
    </Dialog>
  );
}
