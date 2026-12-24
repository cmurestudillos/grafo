import { useEffect, useId, useRef, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import type { Organization } from '../../shared/organization';
import { dailyNotePath } from '../../shared/templates';
import { useAppStore } from './store';

/** Configuración de las notas diarias y las plantillas de la bóveda. */
export function OrganizationSettings({ messages }: { messages: Messages }) {
  const saved = useAppStore((state) => state.organization);
  const vault = useAppStore((state) => state.vault);
  const language = useAppStore((state) => state.settings?.language ?? 'es');
  const { changeOrganization, configure } = useAppStore.getState();
  const [draft, setDraft] = useState<Pick<Organization, 'daily' | 'templateFolder'>>(saved);
  const first = useRef<HTMLInputElement>(null);
  const id = useId();
  const { daily, templateFolder } = draft;
  const close = (): void => {
    configure(false);
  };

  useEffect(() => {
    const previous = document.activeElement;
    first.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const clean = (path: string): string => path.trim().replace(/^\/+|\/+$/g, '');
  const example = dailyNotePath(daily, new Date(), language);
  const template = clean(daily.template);
  const isTemplateMissing = template !== '' && !vault?.notes.some(({ path }) => path === template);
  const isFolderMissing =
    clean(templateFolder) !== '' && !vault?.folders.includes(clean(templateFolder));

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <form
        className="palette organization"
        role="dialog"
        aria-modal="true"
        aria-label={messages.organization}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) close();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (example === null) return;
          changeOrganization({
            daily: { folder: clean(daily.folder), format: daily.format.trim(), template },
            templateFolder: clean(templateFolder),
          });
          close();
        }}
      >
        <datalist id={`${id}-folders`}>
          {vault?.folders.map((folder) => (
            <option key={folder} value={folder} />
          ))}
        </datalist>
        <datalist id={`${id}-notes`}>
          {vault?.notes.map(({ path }) => (
            <option key={path} value={path} />
          ))}
        </datalist>
        <h2>{messages.dailyNotes}</h2>
        <label>
          {messages.dailyFolder}
          <input
            ref={first}
            list={`${id}-folders`}
            placeholder={messages.vaultRoot}
            spellCheck={false}
            value={daily.folder}
            onChange={(event) => {
              setDraft({ ...draft, daily: { ...daily, folder: event.target.value } });
            }}
          />
        </label>
        <label>
          {messages.dailyFormat}
          <input
            spellCheck={false}
            value={daily.format}
            onChange={(event) => {
              setDraft({ ...draft, daily: { ...daily, format: event.target.value } });
            }}
          />
        </label>
        <p className={example === null ? 'warning' : 'muted'} role="status">
          {example === null ? messages.dailyInvalid : messages.dailyExample(example)}
        </p>
        <label>
          {messages.dailyTemplate}
          <input
            list={`${id}-notes`}
            placeholder={messages.noTemplate}
            spellCheck={false}
            value={daily.template}
            onChange={(event) => {
              setDraft({ ...draft, daily: { ...daily, template: event.target.value } });
            }}
          />
        </label>
        {isTemplateMissing && <p className="warning">{messages.brokenLink(template)}</p>}
        <h2>{messages.templates}</h2>
        <label>
          {messages.templateFolder}
          <input
            list={`${id}-folders`}
            spellCheck={false}
            value={templateFolder}
            onChange={(event) => {
              setDraft({ ...draft, templateFolder: event.target.value });
            }}
          />
        </label>
        {isFolderMissing && <p className="warning">{messages.brokenLink(clean(templateFolder))}</p>}
        <p className="muted">{messages.templateHelp}</p>
        <footer>
          <button type="button" className="secondary" onClick={close}>
            {messages.cancel}
          </button>
          <button type="submit" className="secondary" disabled={example === null}>
            {messages.save}
          </button>
        </footer>
      </form>
    </div>
  );
}
