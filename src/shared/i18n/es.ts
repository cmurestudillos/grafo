import type { ErrorCode } from '../errors';

export const es = {
  tagline: 'Tus notas, en tus archivos.',
  openVault: 'Abrir una carpeta',
  openVaultHint: 'Usa una carpeta que ya tenga notas Markdown.',
  createVault: 'Crear una bóveda',
  createVaultHint: 'Elige un nombre y un lugar para la carpeta nueva.',
  recentVaults: 'Bóvedas recientes',
  noRecentVaults: 'Aquí aparecerán las bóvedas que abras.',
  forgetVault: (name: string) => `Quitar ${name} de la lista`,
  language: 'Idioma',
  closeVault: 'Cambiar de bóveda',
  loading: 'Leyendo la bóveda…',
  noteCount: (count: number) => (count === 1 ? '1 nota' : `${count.toLocaleString('es')} notas`),
  emptyVault: 'Esta bóveda todavía no tiene notas.',
  unreadableFolders: (count: number) =>
    count === 1 ? 'No se pudo leer 1 carpeta.' : `No se pudieron leer ${count} carpetas.`,
  dismiss: 'Cerrar aviso',
  dialogPick: 'Abrir bóveda',
  dialogCreate: 'Crear bóveda',
  dialogNewName: 'Mi bóveda',
  errors: {
    'invalid-request': 'La petición no es válida.',
    'vault-not-found': 'La carpeta ya no existe o se ha movido.',
    'vault-not-readable': 'No hay permiso para leer esa carpeta.',
    'vault-already-exists': 'Ya existe un elemento con ese nombre. Elige otro.',
    'vault-not-created': 'No se pudo crear la carpeta en ese lugar.',
    unexpected: 'Ha ocurrido un error inesperado.',
  } satisfies Record<ErrorCode, string>,
};

export type Messages = typeof es;
