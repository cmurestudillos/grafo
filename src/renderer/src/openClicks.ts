import type { MouseEvent } from 'react';
import { wantsNewTab } from './commands';

/** Propiedades de un elemento que abre una nota: el botón central y ⌘/Ctrl piden pestaña nueva. */
export function onOpen(open: (inNewTab: boolean) => unknown) {
  return {
    onClick: (event: MouseEvent) => {
      event.preventDefault();
      void open(wantsNewTab(event));
    },
    onMouseDown: (event: MouseEvent) => {
      // El botón central activaría el desplazamiento automático.
      if (event.button === 1) event.preventDefault();
    },
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1) return;
      event.preventDefault();
      void open(true);
    },
  };
}
