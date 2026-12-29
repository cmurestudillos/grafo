import { describe, expect, it } from 'vitest';
import { en } from '../../shared/i18n/en';
import { es } from '../../shared/i18n/es';
import type { KeyPress } from '../../shared/shortcuts';
import { availableCommands, commandFor, labelOf } from './commands';
import { useAppStore } from './store';

const press = (key: string, keys: Partial<KeyPress> = {}): KeyPress => ({
  ...{ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
  ...keys,
});

describe('commandFor', () => {
  it('usa ⌘ en macOS y Ctrl en los demás', () => {
    expect(commandFor(press('o', { metaKey: true }), true)).toBe('open-switcher');
    expect(commandFor(press('o', { ctrlKey: true }), true)).toBeNull();
    expect(commandFor(press('p', { ctrlKey: true }), false)).toBe('open-commands');
    expect(commandFor(press('F', { ctrlKey: true, shiftKey: true }), false)).toBe('search');
    expect(commandFor(press('o', { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(commandFor(press('o'), false)).toBeNull();
  });

  it('distingue ⌃ de ⌘ y admite un atajo por sistema', () => {
    expect(commandFor(press('Tab', { ctrlKey: true }), true)).toBe('next-tab');
    expect(commandFor(press('Tab', { ctrlKey: true, shiftKey: true }), false)).toBe('previous-tab');
    expect(commandFor(press('Tab', { metaKey: true }), true)).toBeNull();
    expect(commandFor(press('ArrowLeft', { altKey: true }), false)).toBe('go-back');
    expect(commandFor(press('ArrowLeft', { altKey: true }), true)).toBeNull();
    expect(commandFor(press('ArrowLeft', { altKey: true, metaKey: true }), true)).toBe('go-back');
    expect(commandFor(press('o', { ctrlKey: true, metaKey: true }), false)).toBeNull();
  });
});

describe('atajos cambiados', () => {
  const shortcuts = { 'open-switcher': 'Mod+K', search: null, 'toggle-css': 'Mod+J' };
  const find = (key: string, keys: Partial<KeyPress> = {}) =>
    commandFor(press(key, { ctrlKey: true, ...keys }), false, shortcuts);

  it('sustituyen o quitan los de siempre', () => {
    expect(find('k')).toBe('open-switcher');
    expect(find('o')).toBeNull();
    expect(find('f', { shiftKey: true })).toBeNull();
    expect(find('p')).toBe('open-commands');
  });

  it('el que desactiva los estilos es fijo', () => {
    expect(find('j')).toBeNull();
    expect(find('u', { shiftKey: true })).toBe('toggle-css');
  });
});

describe('availableCommands', () => {
  it('sin bóveda solo ofrece lo que se puede hacer', () => {
    const ids = availableCommands(useAppStore.getState());
    expect(ids).toEqual([
      ...['open-settings', 'open-vault', 'create-vault'],
      ...['zoom-in', 'zoom-out', 'zoom-reset', 'toggle-full-screen', 'quit'],
      ...['language-es', 'language-en'],
    ]);
  });

  it('no hay dos acciones con el mismo nombre', () => {
    const state = useAppStore.getState();
    const vault = {
      path: '/b',
      name: 'b',
      notes: [],
      canvases: [],
      folders: [],
      unreadableFolders: [],
    };
    const note = {
      ...{ path: 'a.md', text: '', revision: 0 },
      ...{ status: 'saved' as const, conflict: null },
    };
    const ids = availableCommands({ ...state, vault, note, file: note });
    expect(ids).toContain('move-entry');
    for (const messages of [es, en]) {
      const labels = ids.map((id) => labelOf(id, messages));
      expect(new Set(labels).size).toBe(labels.length);
    }
  });
});
