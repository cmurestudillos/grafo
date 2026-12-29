import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { Messages } from '../shared/i18n';

/**
 * Como el menú por defecto, salvo que Ctrl/⌘+W queda libre: cierra la pestaña, no la ventana.
 * Fuera de macOS no se ve, porque la ventana no tiene marco, pero sus atajos funcionan.
 */
export function installMenu({ menuFile, menuWindow, closeWindow }: Messages): void {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' } as const] : []),
    {
      label: menuFile,
      submenu: [
        { role: 'close', label: closeWindow, accelerator: 'Shift+CommandOrControl+W' },
        ...(process.platform === 'darwin' ? [] : [{ role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { label: menuWindow, submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
