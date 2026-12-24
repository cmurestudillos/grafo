/** Plugins de la bóveda: `.grafo/plugins/<id>/manifest.json` y `main.js`. */

export const PLUGIN_SCHEME = 'grafo-plugin';

/** El identificador es el nombre de la carpeta, y también el servidor de su dirección. */
const PLUGIN_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export const PERMISSIONS = ['notes:read', 'notes:write'] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface Manifest {
  name: string;
  version: string;
  description: string;
  permissions: Permission[];
}

export interface PluginInfo extends Manifest {
  id: string;
  /** Huella del manifiesto y del código: lo que se acepta al activarlo. */
  hash: string;
  /** `changed` si estaba activado y su código ya no es el que se aceptó. */
  state: 'enabled' | 'disabled' | 'changed' | 'invalid';
}

export const isPluginId = (value: unknown): value is string =>
  typeof value === 'string' && PLUGIN_ID.test(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max;

export function parseManifest(source: string): Manifest | null {
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\ufeff/, ''));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { name, version, description = '', permissions = [] } = value as Record<string, unknown>;
  if (!isText(name, 80) || !isText(version, 40)) return null;
  if (typeof description !== 'string' || description.length > 500) return null;
  if (!Array.isArray(permissions)) return null;
  // Uno desconocido invalida el plugin: no se podría explicar qué se está aceptando.
  const known = PERMISSIONS.filter((permission) => permissions.includes(permission));
  if (permissions.some((permission) => !known.includes(permission as Permission))) return null;
  return { name: name.trim(), version, description, permissions: known };
}
