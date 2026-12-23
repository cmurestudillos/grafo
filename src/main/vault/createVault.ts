import { mkdir } from 'node:fs/promises';
import { errnoOf, GrafoError } from '../../shared/errors';

/** Crea la carpeta de la bóveda. Nunca reutiliza ni sobrescribe algo que ya exista. */
export async function createVaultFolder(path: string): Promise<void> {
  try {
    await mkdir(path);
  } catch (error) {
    throw new GrafoError(
      errnoOf(error) === 'EEXIST' ? 'vault-already-exists' : 'vault-not-created',
      { cause: error },
    );
  }
}
