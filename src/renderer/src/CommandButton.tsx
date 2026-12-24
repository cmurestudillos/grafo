import type { ReactNode } from 'react';
import type { Messages } from '../../shared/i18n';
import { isAvailable, labelOf, runCommand, shortcutOf, type CommandId } from './commands';
import { useAppStore } from './store';

interface Props {
  id: CommandId;
  messages: Messages;
  /** El icono. */
  children: ReactNode;
}

export function CommandButton({ id, messages, children }: Props) {
  const canRun = useAppStore((state) => isAvailable(id, state));
  const label = labelOf(id, messages);
  const shortcut = shortcutOf(id, messages);
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={shortcut === null ? label : `${label} (${shortcut})`}
      disabled={!canRun}
      onClick={() => {
        runCommand(id);
      }}
    >
      {children}
    </button>
  );
}
