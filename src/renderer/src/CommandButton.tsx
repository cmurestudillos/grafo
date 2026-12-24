import type { ReactNode } from 'react';
import type { Messages } from '../../shared/i18n';
import { isAvailable, labelOf, runCommand, shortcutOf, type CommandId } from './commands';
import { useAppStore } from './store';

interface Props {
  id: CommandId;
  messages: Messages;
  /** Por defecto, si la acción está disponible en el panel activo. */
  isEnabled?: boolean;
  /** Si lo que muestra ya está a la vista. */
  isPressed?: boolean;
  /** El icono. */
  children: ReactNode;
}

export function CommandButton({ id, messages, isEnabled, isPressed, children }: Props) {
  const canRun = useAppStore((state) => isEnabled ?? isAvailable(id, state));
  const label = labelOf(id, messages);
  // Vuelve a pintarse si cambian los atajos.
  useAppStore((state) => state.settings?.shortcuts);
  const shortcut = shortcutOf(id, messages);
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={shortcut === null ? label : `${label} (${shortcut})`}
      aria-pressed={isPressed}
      disabled={!canRun}
      onClick={() => {
        runCommand(id);
      }}
    >
      {children}
    </button>
  );
}
