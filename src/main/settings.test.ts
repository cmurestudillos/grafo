import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '../shared/preferences';
import { MAX_RECENT_VAULTS, SettingsStore } from './settings';

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'grafo-settings-'));
  file = join(folder, 'settings.json');
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('SettingsStore', () => {
  it('empieza con valores por defecto', async () => {
    const store = await SettingsStore.load(file, 'es');
    expect(store.current).toEqual({
      ...DEFAULT_PREFERENCES,
      language: 'es',
      editorMode: 'live',
      linksPanel: false,
      recentVaults: [],
    });
  });

  it('conserva los cambios al volver a cargar', async () => {
    const store = await SettingsStore.load(file, 'es');
    await store.setLanguage('en');
    await store.rememberVault('/notas/trabajo', 5);
    expect((await SettingsStore.load(file, 'es')).current).toEqual({
      ...DEFAULT_PREFERENCES,
      language: 'en',
      editorMode: 'live',
      linksPanel: false,
      recentVaults: [{ path: '/notas/trabajo', name: 'trabajo', lastOpened: 5 }],
    });
  });

  it('pone primero la última bóveda abierta, sin duplicados', async () => {
    const store = await SettingsStore.load(file, 'es');
    for (const path of ['/a', '/b', '/a']) await store.rememberVault(path);
    expect(store.current.recentVaults.map((vault) => vault.path)).toEqual(['/a', '/b']);
  });

  it('limita la lista de recientes', async () => {
    const store = await SettingsStore.load(file, 'es');
    for (let i = 0; i < MAX_RECENT_VAULTS + 3; i++) await store.rememberVault(`/v${i}`);
    expect(store.current.recentVaults).toHaveLength(MAX_RECENT_VAULTS);
  });

  it('conserva la carpeta de adjuntos al reabrir la bóveda y al moverla', async () => {
    const store = await SettingsStore.load(file, 'es');
    await store.rememberVault('/a');
    expect(store.attachmentFolder('/a')).toBeUndefined();
    await store.setAttachmentFolder('/a', 'medios/fotos');
    await store.rememberVault('/a');
    await store.relocateAttachments('/a', 'otra', 'x');
    expect(store.attachmentFolder('/a')).toBe('medios/fotos');
    await store.relocateAttachments('/a', 'medios', 'archivo');
    expect((await SettingsStore.load(file, 'es')).attachmentFolder('/a')).toBe('archivo/fotos');
  });

  it('guarda las preferencias válidas y descarta las demás', async () => {
    const store = await SettingsStore.load(file, 'es');
    const shortcuts = { search: 'Mod+K', 'open-graph': null };
    await store.change({ theme: 'dark', shortcuts });
    expect((await SettingsStore.load(file, 'es')).current).toMatchObject({
      ...{ theme: 'dark', shortcuts, css: '' },
    });
    const wrong = { theme: 'rosa', shortcuts: { search: 'K', a: 'Mod+J' }, snapshots: { days: 0 } };
    await writeFile(file, JSON.stringify(wrong));
    const { current } = await SettingsStore.load(file, 'es');
    expect(current).toMatchObject({ ...DEFAULT_PREFERENCES, shortcuts: { a: 'Mod+J' } });
  });

  it('olvida una bóveda', async () => {
    const store = await SettingsStore.load(file, 'es');
    await store.rememberVault('/a');
    await store.forgetVault('/a');
    expect(store.isRecent('/a')).toBe(false);
  });

  it('guarda el último valor cuando hay escrituras simultáneas', async () => {
    const store = await SettingsStore.load(file, 'es');
    await Promise.all(['/a', '/b', '/c'].map((path) => store.rememberVault(path)));
    const reloaded = await SettingsStore.load(file, 'es');
    expect(reloaded.current.recentVaults.map((vault) => vault.path)).toEqual(['/c', '/b', '/a']);
  });

  it.each(['{ roto', 'null', '{"language":"fr","recentVaults":[{"path":1}]}'])(
    'descarta contenido no válido: %s',
    async (content) => {
      await writeFile(file, content);
      const store = await SettingsStore.load(file, 'es');
      expect(store.current).toEqual({
        ...DEFAULT_PREFERENCES,
        language: 'es',
        editorMode: 'live',
        linksPanel: false,
        recentVaults: [],
      });
    },
  );
});
