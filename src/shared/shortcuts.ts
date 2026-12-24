/** Atajos de teclado escritos como texto: `Mod+Shift+F`. `Mod` es ⌘ en macOS y Ctrl en los demás. */

/** Lo que hace falta de un `KeyboardEvent`. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Combinación elegida para cada acción. `null` si no tiene ninguna. */
export type Shortcuts = Readonly<Record<string, string | null>>;

const MODIFIER_KEYS = ['Control', 'Meta', 'Shift', 'Alt', 'AltGraph', 'CapsLock', 'Dead', 'Fn'];
const SHORTCUT = /^(?:(?:Mod\+)?(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?[^+\s]{1,20})$/;
const NEEDED = /^(?:(?:Mod|Ctrl|Alt)\+|(?:Shift\+)?F\d{1,2}$)/;
/** Son de cualquier aplicación: sin ellas no se podría copiar, deshacer ni salir. */
const RESERVED = ['C', 'V', 'X', 'A', 'Z', 'Shift+Z', 'Y', 'Q', 'Shift+W'].map(
  (keys) => `Mod+${keys}`,
);

/** Una tecla suelta no vale: se escribiría en la nota. */
export function isShortcut(value: unknown): value is string {
  return typeof value === 'string' && SHORTCUT.test(value) && NEEDED.test(value);
}

export const isReserved = (shortcut: string): boolean => RESERVED.includes(shortcut);

/** Texto de la combinación pulsada. `null` si solo hay modificadores o es del sistema. */
export function shortcutFrom(event: KeyPress, onMac: boolean): string | null {
  const { key, code, ctrlKey, metaKey, shiftKey, altKey } = event;
  // La tecla Windows se reserva para el sistema.
  if (MODIFIER_KEYS.includes(key) || (!onMac && metaKey)) return null;
  // En macOS, ⌥ cambia el carácter: la tecla se reconoce por su sitio.
  const physical = onMac && altKey ? /^(?:Key|Digit)(\w)$/.exec(code)?.[1] : undefined;
  return [
    ...((onMac ? metaKey : ctrlKey) ? ['Mod'] : []),
    ...(onMac && ctrlKey ? ['Ctrl'] : []),
    ...(altKey ? ['Alt'] : []),
    ...(shiftKey ? ['Shift'] : []),
    physical ?? (key.length === 1 ? key.toUpperCase() : key),
  ].join('+');
}

export function parseShortcuts(value: unknown): Shortcuts | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string | null] => entry[1] === null || isShortcut(entry[1]),
  );
  return Object.fromEntries(entries);
}
