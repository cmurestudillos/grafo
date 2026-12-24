import { describe, expect, it } from 'vitest';
import { isPluginId, parseManifest } from './plugins';
import { parsePreferencesChange } from './preferences';
import { isShortcut, shortcutFrom, type KeyPress } from './shortcuts';

const press = (key: string, keys: Partial<KeyPress> = {}): KeyPress => ({
  ...{ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false },
  ...keys,
});

describe('atajos', () => {
  it('escribe la combinación en un orden fijo', () => {
    const all = { ctrlKey: true, metaKey: true, shiftKey: true };
    expect(shortcutFrom(press('k', all), true)).toBe('Mod+Ctrl+Shift+K');
    expect(shortcutFrom(press('k', { ctrlKey: true }), false)).toBe('Mod+K');
    expect(shortcutFrom(press('k', { metaKey: true }), false)).toBeNull();
    expect(shortcutFrom(press('Shift', { shiftKey: true }), true)).toBeNull();
    // ⌥ escribe otro carácter en macOS.
    const option = { altKey: true, metaKey: true, code: 'KeyN' };
    expect(shortcutFrom(press('ñ', option), true)).toBe('Mod+Alt+N');
  });

  it('exige un modificador o una tecla de función', () => {
    for (const valid of ['Mod+K', 'Alt+ArrowLeft', 'F5', 'Shift+F5', 'Mod+,']) {
      expect(isShortcut(valid)).toBe(true);
    }
    for (const wrong of ['K', 'Shift+K', 'Mod+', 'Mod++', 'Shift+Mod+K', 'F', 5, null]) {
      expect(isShortcut(wrong)).toBe(false);
    }
  });
});

it('un cambio de preferencias solo admite valores conocidos', () => {
  expect(parsePreferencesChange({ theme: 'light' })).toEqual({ theme: 'light' });
  expect(parsePreferencesChange({ snapshots: { minutes: 1, days: 2, otro: 3 } })).toEqual({
    snapshots: { minutes: 1, days: 2 },
  });
  for (const wrong of [null, { theme: 'x' }, { otro: 1 }, { recentVaults: [] }, { css: 1 }]) {
    expect(parsePreferencesChange(wrong)).toBeNull();
  }
});

describe('manifiesto', () => {
  const parse = (value: unknown) => parseManifest(JSON.stringify(value));
  const base = { name: 'Uno', version: '1' };

  it('acepta lo mínimo y ordena los permisos', () => {
    expect(parse(base)).toEqual({ ...base, description: '', permissions: [] });
    expect(parse({ ...base, permissions: ['notes:write', 'notes:read'] })?.permissions).toEqual([
      ...['notes:read', 'notes:write'],
    ]);
  });

  it('rechaza lo que no puede explicar', () => {
    expect(parse({ ...base, permissions: ['disk'] })).toBeNull();
    expect(parse({ ...base, permissions: 'notes:read' })).toBeNull();
    expect(parse({ version: '1' })).toBeNull();
    expect(parse({ ...base, name: 'x'.repeat(81) })).toBeNull();
    expect(parseManifest('{')).toBeNull();
  });

  it('el identificador sirve como dirección', () => {
    expect(['ejemplo', 'a', 'mi-plugin-2'].every(isPluginId)).toBe(true);
    expect(['', '-a', 'A', 'a.b', 'a/b', '..', 'ñ'].some(isPluginId)).toBe(false);
  });
});
