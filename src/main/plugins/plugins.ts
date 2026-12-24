/** Lee los plugins de la bóveda y recuerda cuáles ha aceptado el usuario. */
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { errnoOf, GrafoError } from '../../shared/errors';
import { isPluginId, parseManifest, type Manifest, type PluginInfo } from '../../shared/plugins';
import { VaultStore } from '../layouts';

const PLUGINS_PATH = ['.grafo', 'plugins'];
const MAX_PLUGINS = 100;
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_CODE_BYTES = 5 * 1024 * 1024;

/** Huella aceptada de cada plugin. */
type Accepted = Record<string, string>;

interface Loaded {
  manifest: Manifest;
  code: Buffer;
  hash: string;
}

export class PluginStore {
  readonly #accepted: VaultStore<Accepted>;

  /** Lo aceptado va fuera de la bóveda: una bóveda no puede traer plugins ya activados. */
  constructor(folder: string) {
    this.#accepted = new VaultStore(folder, parseAccepted);
  }

  async list(root: string): Promise<PluginInfo[]> {
    const accepted = (await this.#accepted.load(root)) ?? {};
    const names = (await isRealFolder(root, PLUGINS_PATH))
      ? await readdir(join(root, ...PLUGINS_PATH)).catch(() => [])
      : [];
    const plugins: PluginInfo[] = [];
    for (const id of names.sort().slice(0, MAX_PLUGINS)) {
      if (id.startsWith('.') || !(await isRealFolder(root, [...PLUGINS_PATH, id]))) continue;
      const loaded = await load(root, id);
      if (loaded === null) {
        const empty = { version: '', description: '', permissions: [], hash: '' };
        plugins.push({ id, name: id, ...empty, state: 'invalid' });
        continue;
      }
      const { manifest, hash } = loaded;
      const known = Object.hasOwn(accepted, id) ? accepted[id] : undefined;
      const state = known === undefined ? 'disabled' : known === hash ? 'enabled' : 'changed';
      plugins.push({ id, ...manifest, hash, state });
    }
    return plugins;
  }

  /** `hash` es el de lo que ha visto el usuario: si ya es otro, no se acepta. */
  async enable(root: string, id: string, hash: string): Promise<void> {
    if ((await load(root, id))?.hash !== hash) throw new GrafoError('plugin-changed');
    await this.#accepted.save(root, { ...(await this.#accepted.load(root)), [id]: hash });
  }

  async disable(root: string, id: string): Promise<void> {
    const accepted = { ...(await this.#accepted.load(root)) };
    await this.#accepted.save(
      root,
      Object.fromEntries(Object.entries(accepted).filter(([key]) => key !== id)),
    );
  }

  /** Código de un plugin, solo si es justo el que se aceptó. */
  async codeOf(root: string, id: string): Promise<Buffer | null> {
    const accepted = (await this.#accepted.load(root)) ?? {};
    if (!Object.hasOwn(accepted, id)) return null;
    const loaded = await load(root, id);
    return loaded !== null && loaded.hash === accepted[id] ? loaded.code : null;
  }

  /** Crea la carpeta si hace falta. Solo cuando el usuario la pide. */
  async folder(root: string): Promise<string> {
    for (const depth of PLUGINS_PATH.keys()) {
      const segments = PLUGINS_PATH.slice(0, depth + 1);
      try {
        await mkdir(join(root, ...segments));
      } catch (error) {
        if (errnoOf(error) !== 'EEXIST') {
          throw new GrafoError('entry-not-permitted', { cause: error });
        }
      }
      if (!(await isRealFolder(root, segments))) throw new GrafoError('invalid-request');
    }
    return join(root, ...PLUGINS_PATH);
  }

  prune(vaults: readonly string[]): Promise<void> {
    return this.#accepted.prune(vaults);
  }
}

function parseAccepted(value: unknown): Accepted | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => isPluginId(entry[0]) && typeof entry[1] === 'string',
    ),
  );
}

/** Ningún tramo puede ser un enlace simbólico: llevaría fuera de la bóveda. */
async function isRealFolder(root: string, segments: readonly string[]): Promise<boolean> {
  try {
    for (const depth of segments.keys()) {
      const stats = await lstat(join(root, ...segments.slice(0, depth + 1)));
      if (!stats.isDirectory()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function load(root: string, id: string): Promise<Loaded | null> {
  if (!isPluginId(id) || !(await isRealFolder(root, [...PLUGINS_PATH, id]))) return null;
  const folder = join(root, ...PLUGINS_PATH, id);
  const [source, code] = await Promise.all([
    readSmallFile(join(folder, 'manifest.json'), MAX_MANIFEST_BYTES),
    readSmallFile(join(folder, 'main.js'), MAX_CODE_BYTES),
  ]);
  const manifest = source && parseManifest(source.toString('utf8'));
  if (!manifest || code === null) return null;
  // Con la longitud, mover texto de un archivo al otro también cambia la huella.
  const hash = createHash('sha256').update(`${source.length}\n`).update(source).update(code);
  return { manifest, code, hash: hash.digest('hex') };
}

async function readSmallFile(file: string, maxBytes: number): Promise<Buffer | null> {
  try {
    const stats = await lstat(file);
    return stats.isFile() && stats.size <= maxBytes ? await readFile(file) : null;
  } catch {
    return null;
  }
}
