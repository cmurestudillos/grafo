import { useEffect, useRef, useState } from 'react';
import type { Messages } from '../../../shared/i18n';
import { MAX_CSS_LENGTH, THEMES, type Theme } from '../../../shared/preferences';
import type { AppSettings } from '../../../shared/types';
import { shortcutOf } from '../commands';
import { useAppStore } from '../store';

const SAVE_DELAY_MS = 300;

export function Appearance({ settings, messages }: { settings: AppSettings; messages: Messages }) {
  const { changePreferences } = useAppStore.getState();
  const [css, setCss] = useState(settings.css);
  /** Lo escrito que aún no se ha guardado. */
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (pending.current === null) return;
    const timer = setTimeout(() => {
      pending.current = null;
      void changePreferences({ css });
    }, SAVE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [css, changePreferences]);

  // Al cerrar la ventana no se pierde lo último.
  useEffect(
    () => () => {
      if (pending.current !== null) void changePreferences({ css: pending.current });
    },
    [changePreferences],
  );

  return (
    <>
      <label>
        {messages.theme}
        <select
          value={settings.theme}
          onChange={(event) => {
            void changePreferences({ theme: event.target.value as Theme });
          }}
        >
          {THEMES.map((theme) => (
            <option key={theme} value={theme}>
              {messages.themes[theme]}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.isCssEnabled}
          onChange={(event) => {
            void changePreferences({ isCssEnabled: event.target.checked });
          }}
        />
        {messages.enableCss}
      </label>
      <textarea
        aria-label={messages.customCss}
        placeholder={':root {\n  --accent: #7a4fa3;\n}'}
        spellCheck={false}
        maxLength={MAX_CSS_LENGTH}
        value={css}
        onChange={(event) => {
          pending.current = event.target.value;
          setCss(event.target.value);
        }}
      />
      <p className="muted">{messages.cssHelp(shortcutOf('toggle-css', messages) ?? '')}</p>
    </>
  );
}
