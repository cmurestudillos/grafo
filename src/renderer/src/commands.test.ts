import { describe, expect, it } from 'vitest';
import { en } from '../../shared/i18n/en';
import { es } from '../../shared/i18n/es';
import { availableCommands, commandFor, labelOf, type KeyPress } from './commands';
import { useAppStore } from './store';

const press = (key: string, keys: Partial<KeyPress> = {}): KeyPress => ({
  ...{ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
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

describe('availableCommands', () => {
  it('sin bóveda solo ofrece lo que se puede hacer', () => {
    const ids = availableCommands(useAppStore.getState());
    expect(ids).toEqual(['open-vault', 'create-vault', 'language-es', 'language-en']);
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
