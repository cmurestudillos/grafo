/** Rutas relativas a la bóveda, siempre con `/`. La raíz es la cadena vacía. */

export const NOTE_EXTENSION = /\.md$/i;
export const CANVAS_EXTENSION = /\.canvas$/i;
/** Lo que se abre en una pestaña y se guarda como texto. */
export const DOCUMENT_EXTENSION = /\.(md|canvas)$/i;

const RESERVED_ON_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
// Además de lo que prohíbe algún sistema, `# ^ [ ] |` romperían los wikilinks.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARACTERS = /[\\/:*?"<>|#^[\]\u0000-\u001f]/;

/** Nombre válido en macOS, Windows y Linux, para que la bóveda se pueda llevar de uno a otro. */
export function isValidName(name: string): boolean {
  return (
    name !== '' &&
    !name.startsWith('.') &&
    !/[. ]$/.test(name) &&
    !FORBIDDEN_CHARACTERS.test(name) &&
    !RESERVED_ON_WINDOWS.test(name)
  );
}

export function parentOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

export function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Nombre de una nota o de un canvas, sin su extensión. */
export function noteNameOf(path: string): string {
  return baseNameOf(path).replace(DOCUMENT_EXTENSION, '');
}

export function joinPath(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

/** Para comparar rutas y nombres: iguala mayúsculas y las dos formas Unicode de las tildes. */
export function foldCase(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

export function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** Ruta de `path` después de que `from`, él mismo o una carpeta que lo contiene, pase a `to`. */
export function relocatePath(path: string, from: string, to: string): string {
  return isInside(path, from) ? to + path.slice(from.length) : path;
}
