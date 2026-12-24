/** Preferencias que se cambian en la ventana de ajustes. */
import { parseShortcuts, type Shortcuts } from './shortcuts';
import { DEFAULT_SNAPSHOTS, parseSnapshotSettings, type SnapshotSettings } from './snapshots';

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const MAX_CSS_LENGTH = 200_000;

export interface Preferences {
  theme: Theme;
  /** Estilos escritos por el usuario. */
  css: string;
  isCssEnabled: boolean;
  /** Solo los atajos que se han cambiado. */
  shortcuts: Shortcuts;
  snapshots: SnapshotSettings;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  css: '',
  isCssEnabled: true,
  shortcuts: {},
  snapshots: DEFAULT_SNAPSHOTS,
};

type Parsers = { [K in keyof Preferences]: (value: unknown) => Preferences[K] | null };

const PARSERS: Parsers = {
  theme: (value) => THEMES.find((theme) => theme === value) ?? null,
  css: (value) => (typeof value === 'string' && value.length <= MAX_CSS_LENGTH ? value : null),
  isCssEnabled: (value) => (typeof value === 'boolean' ? value : null),
  shortcuts: parseShortcuts,
  snapshots: parseSnapshotSettings,
};

/** Lo válido de un cambio. `null` si algo no lo es. */
export function parsePreferencesChange(value: unknown): Partial<Preferences> | null {
  if (typeof value !== 'object' || value === null) return null;
  const change: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!Object.hasOwn(PARSERS, key)) return null;
    const parsed = PARSERS[key as keyof Preferences](item);
    if (parsed === null) return null;
    change[key] = parsed;
  }
  return change;
}

/** Lo que falte o esté dañado toma su valor por defecto. */
export function parsePreferences(source: Record<string, unknown>): Preferences {
  const preferences: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
  for (const key of Object.keys(PARSERS) as (keyof Preferences)[]) {
    preferences[key] = PARSERS[key](source[key]) ?? DEFAULT_PREFERENCES[key];
  }
  return preferences as unknown as Preferences;
}
