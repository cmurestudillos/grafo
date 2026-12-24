/** Versiones anteriores de las notas y los canvas. */

export interface SnapshotSettings {
  /** Tiempo mínimo entre dos versiones del mismo archivo. */
  minutes: number;
  /** Días que se conservan. */
  days: number;
}

export const DEFAULT_SNAPSHOTS: SnapshotSettings = { minutes: 5, days: 30 };
export const SNAPSHOT_LIMITS = { minutes: 1_440, days: 3_650 } as const;

/** Versión guardada. El contenido era el que tenía el archivo hasta ese momento. */
export interface Version {
  /** Milisegundos desde la época Unix. La identifica dentro de su archivo. */
  at: number;
  /** Lo que ocupa en disco, comprimida. */
  size: number;
}

export interface HistoryFile {
  path: string;
  count: number;
  /** Fecha de la última versión. */
  last: number;
}

export function parseSnapshotSettings(value: unknown): SnapshotSettings | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('minutes' in value) || !('days' in value)) return null;
  const { minutes, days } = value;
  const isValid = (amount: unknown, max: number): amount is number =>
    Number.isInteger(amount) && Number(amount) >= 1 && Number(amount) <= max;
  return isValid(minutes, SNAPSHOT_LIMITS.minutes) && isValid(days, SNAPSHOT_LIMITS.days)
    ? { minutes, days }
    : null;
}
