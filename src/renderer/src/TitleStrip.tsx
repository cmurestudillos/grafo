import { useRef, useState } from 'react';
import type { Messages } from '../../shared/i18n';
import { isAvailable, isMac, labelOf, runCommand, type CommandId } from './commands';
import { ContextMenu } from './ContextMenu';
import { MenuIcon } from './icons';
import { useAppStore } from './store';

const MENU: CommandId[] = [
  'open-vault',
  'create-vault',
  'close-vault',
  'open-commands',
  'open-settings',
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'toggle-full-screen',
  'quit',
];

/** Parte superior de la ventana, de la que se arrastra. Con `messages`, lleva el menú. */
export function TitleStrip({ messages }: { messages?: Messages }) {
  return (
    <div className="title-strip">
      {/* En macOS el menú está en la barra del sistema. */}
      {messages && !isMac() && <AppMenu messages={messages} />}
    </div>
  );
}

function AppMenu({ messages }: { messages: Messages }) {
  const button = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-button"
        aria-label={messages.appMenu}
        title={messages.appMenu}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onPointerDown={(event) => {
          // El menú se cierra al pulsar fuera: aquí volvería a abrirse con el clic.
          event.stopPropagation();
        }}
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          setPlace(place === null ? { x: left, y: bottom } : null);
        }}
      >
        <MenuIcon />
      </button>
      {place && (
        <ContextMenu
          {...place}
          label={messages.appMenu}
          items={MENU.filter((id) => isAvailable(id, useAppStore.getState())).map((id) => ({
            label: labelOf(id, messages),
            run: () => {
              runCommand(id);
            },
          }))}
          onClose={() => {
            setPlace(null);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
