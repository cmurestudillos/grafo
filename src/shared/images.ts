import { isValidName } from './paths';

/** Imágenes que Grafo muestra y admite como adjuntos: extensión y tipo MIME. */
const IMAGE_TYPES: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
  ['bmp', 'image/bmp'],
  ['svg', 'image/svg+xml'],
  ['ico', 'image/x-icon'],
]);

export const IMAGE_SCHEME = 'grafo-file';

/** `null` si la ruta no es de una imagen. */
export function imageTypeOf(path: string): string | null {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
  return (extension !== undefined && IMAGE_TYPES.get(extension)) || null;
}

/** Con punto. `null` si no es un tipo de imagen admitido. */
export function imageExtensionOf(type: string): string | null {
  for (const [extension, known] of IMAGE_TYPES) if (known === type) return `.${extension}`;
  return null;
}

/** Dirección con la que la interfaz pide a main una imagen de la bóveda. */
export function imageUrl(path: string): string {
  return `${IMAGE_SCHEME}://vault/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** `null` si la dirección no es de una imagen de la bóveda. */
export function imagePathOf(url: string): string | null {
  try {
    const { protocol, host, pathname } = new URL(url);
    if (protocol !== `${IMAGE_SCHEME}:` || host !== 'vault') return null;
    const path = pathname.slice(1).split('/').map(decodeURIComponent).join('/');
    return imageTypeOf(path) === null || path.includes('\0') ? null : path;
  } catch {
    return null;
  }
}

/** Tamaño escrito en `![[foto.png|300]]` o `![[foto.png|300x200]]`. */
export function parseImageSize(text: string | null): { width: number; height?: number } | null {
  const match = /^\s*(\d{1,5})(?:x(\d{1,5}))?\s*$/.exec(text ?? '');
  if (!match) return null;
  const [, width, height] = match;
  return { width: Number(width), ...(height !== undefined && { height: Number(height) }) };
}

/**
 * Nombre, sin extensión, de un adjunto nuevo. Lo que se pega del portapapeles llega como
 * `image.png`: en ese caso, o si el nombre no vale para un archivo, se usa la fecha.
 */
export function attachmentName(original: string, fallback: string, now: Date): string {
  const name = original.replace(/\.[^.]*$/, '').trim();
  if (name.toLowerCase() !== 'image' && isValidName(name) && name.length <= 150) return name;
  const pad = (value: number): string => String(value).padStart(2, '0');
  const day = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('');
  return `${fallback} ${day} ${time}`;
}
