import { useEffect, useRef, type ReactNode } from 'react';
import type { Messages } from '../../shared/i18n';
import { CloseIcon } from './icons';

interface Props {
  title: string;
  messages: Messages;
  onClose: () => void;
  children: ReactNode;
}

/** Ventana sobre la aplicación. Se cierra con Esc o con un clic fuera. */
export function Dialog({ title, messages, onClose, children }: Props) {
  const box = useRef<HTMLDivElement>(null);

  // Al cerrar, el foco vuelve a donde estaba.
  useEffect(() => {
    const previous = document.activeElement;
    box.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  // En la ventana: el foco puede perderse si desaparece el botón que lo tenía.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        className="palette dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={messages.close}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
