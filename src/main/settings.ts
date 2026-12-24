import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { isEditorMode, isLanguage } from '../shared/ipc';
import { relocatePath } from '../shared/paths';
import { parsePreferences, type Preferences } from '../shared/preferences';
import type { AppSettings, EditorMode, Language, RecentVault } from '../shared/types';

export const MAX_RECENT_VAULTS = 10;

/** Preferencias de la aplicación, en un JSON fuera de las bóvedas. */
export class SettingsStore {
  readonly #file: string;
  #settings: AppSettings;
  #pendingWrite: Promise<void> = Promise.resolve();

  private constructor(file: string, settings: AppSettings) {
    this.#file = file;
    this.#settings = settings;
  }

  static async load(file: string, defaultLanguage: Language): Promise<SettingsStore> {
    let stored: unknown;
    try {
      stored = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      // Primera ejecución o archivo dañado: se empieza con los valores por defecto.
    }
    return new SettingsStore(file, parseSettings(stored, defaultLanguage));
  }

  get current(): AppSettings {
    return this.#settings;
  }

  setLanguage(language: Language): Promise<AppSettings> {
    return this.#update({ ...this.#settings, language });
  }

  setEditorMode(editorMode: EditorMode): Promise<AppSettings> {
    return this.#update({ ...this.#settings, editorMode });
  }

  setLinksPanel(linksPanel: boolean): Promise<AppSettings> {
    return this.#update({ ...this.#settings, linksPanel });
  }

  change(change: Partial<Preferences>): Promise<AppSettings> {
    return this.#update({ ...this.#settings, ...change });
  }

  attachmentFolder(path: string): string | undefined {
    return this.#settings.recentVaults.find((recent) => recent.path === path)?.attachmentFolder;
  }

  setAttachmentFolder(path: string, attachmentFolder: string): Promise<AppSettings> {
    return this.#update({
      ...this.#settings,
      recentVaults: this.#settings.recentVaults.map((recent) =>
        recent.path === path ? { ...recent, attachmentFolder } : recent,
      ),
    });
  }

  /** La carpeta de adjuntos sigue siendo la misma aunque cambie de nombre o de sitio. */
  async relocateAttachments(path: string, from: string, to: string): Promise<void> {
    const folder = this.attachmentFolder(path);
    if (folder === undefined || folder === '') return;
    const relocated = relocatePath(folder, from, to);
    if (relocated !== folder) await this.setAttachmentFolder(path, relocated);
  }

  rememberVault(path: string, now = Date.now()): Promise<AppSettings> {
    const attachmentFolder = this.attachmentFolder(path);
    const vault: RecentVault = {
      path,
      name: vaultName(path),
      lastOpened: now,
      ...(attachmentFolder !== undefined && { attachmentFolder }),
    };
    const others = this.#settings.recentVaults.filter((recent) => recent.path !== path);
    return this.#update({
      ...this.#settings,
      recentVaults: [vault, ...others].slice(0, MAX_RECENT_VAULTS),
    });
  }

  forgetVault(path: string): Promise<AppSettings> {
    return this.#update({
      ...this.#settings,
      recentVaults: this.#settings.recentVaults.filter((recent) => recent.path !== path),
    });
  }

  isRecent(path: string): boolean {
    return this.#settings.recentVaults.some((recent) => recent.path === path);
  }

  async #update(next: AppSettings): Promise<AppSettings> {
    this.#settings = next;
    // En cola: dos escrituras a la vez podrían dejar guardada la más antigua.
    const write = this.#pendingWrite.then(() => this.#write(next));
    this.#pendingWrite = write.catch(() => undefined);
    await write;
    return next;
  }

  async #write(settings: AppSettings): Promise<void> {
    const temporary = `${this.#file}.tmp`;
    await mkdir(dirname(this.#file), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
    await rename(temporary, this.#file);
  }
}

/** Nombre visible de una bóveda. La raíz de un disco no tiene `basename`. */
export function vaultName(path: string): string {
  return basename(path) || path;
}

function parseSettings(stored: unknown, defaultLanguage: Language): AppSettings {
  const source = isRecord(stored) ? stored : {};
  const recents = Array.isArray(source['recentVaults']) ? source['recentVaults'] : [];
  return {
    ...parsePreferences(source),
    language: isLanguage(source['language']) ? source['language'] : defaultLanguage,
    editorMode: isEditorMode(source['editorMode']) ? source['editorMode'] : 'live',
    linksPanel: source['linksPanel'] === true,
    recentVaults: recents.filter(isRecentVault).slice(0, MAX_RECENT_VAULTS),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRecentVault(value: unknown): value is RecentVault {
  return (
    isRecord(value) &&
    typeof value['path'] === 'string' &&
    typeof value['name'] === 'string' &&
    typeof value['lastOpened'] === 'number' &&
    (value['attachmentFolder'] === undefined || typeof value['attachmentFolder'] === 'string')
  );
}
