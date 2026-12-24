export const ERROR_CODES = [
  'invalid-request',
  'vault-not-found',
  'vault-not-readable',
  'vault-already-exists',
  'vault-not-created',
  'vault-not-watched',
  'invalid-name',
  'entry-not-found',
  'entry-already-exists',
  'entry-not-permitted',
  'move-into-itself',
  'trash-failed',
  'disk-full',
  'note-not-text',
  'attachment-too-large',
  'image-not-loaded',
  'index-not-ready',
  'search-too-slow',
  'mention-changed',
  'undo-unavailable',
  'version-not-found',
  'plugin-changed',
  'unexpected',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export class GrafoError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'GrafoError';
    this.code = code;
  }
}

/** Código `errno` de Node (`ENOENT`, `EACCES`...), si el error lo tiene. */
export function errnoOf(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return undefined;
}
