/** Imágenes de la bóveda, adjuntos nuevos e imágenes de internet. */
import { protocol, session } from 'electron';
import { GrafoError } from '../shared/errors';
import { IMAGE_SCHEME, imagePathOf, imageTypeOf } from '../shared/images';
import { PLUGIN_SCHEME } from '../shared/plugins';
import { readAttachment } from './vault/files';

const MAX_WEB_IMAGE_BYTES = 25 * 1024 * 1024;
const WEB_IMAGE_TIMEOUT_MS = 20_000;
/** Sin `persist:`, no guarda nada en disco. */
const WEB_PARTITION = 'grafo-web';

/** Hay que llamarla antes de que la aplicación esté lista. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true } },
    { scheme: PLUGIN_SCHEME, privileges: { standard: true, secure: true } },
  ]);
}

/** Sirve las imágenes de la bóveda abierta, y nada más que imágenes. */
export function serveImages(getRoot: () => string | null): void {
  protocol.handle(IMAGE_SCHEME, async ({ url }) => {
    const root = getRoot();
    const path = imagePathOf(url);
    const type = path === null ? null : imageTypeOf(path);
    if (root === null || path === null || type === null) return new Response(null, { status: 404 });
    try {
      return new Response(new Uint8Array(await readAttachment(root, path)), {
        headers: {
          'Content-Type': type,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          // Un SVG no puede ejecutar nada ni pedir nada fuera.
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

/** Descarga la imagen sin cookies. La interfaz no tiene acceso a la red. */
export async function loadWebImage(url: string): Promise<string> {
  let type: string;
  const chunks: Uint8Array[] = [];
  try {
    // La sesión de la ventana no tiene red: ver `blockNetwork`.
    const response = await session.fromPartition(WEB_PARTITION).fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(WEB_IMAGE_TIMEOUT_MS),
    });
    type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!response.ok || !/^image\/[\w.+-]+$/.test(type) || !response.body) {
      throw new Error(`Respuesta ${response.status} de tipo «${type}»`);
    }
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_WEB_IMAGE_BYTES) throw new GrafoError('attachment-too-large');
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof GrafoError) throw error;
    throw new GrafoError('image-not-loaded', { cause: error });
  }
  return `data:${type};base64,${Buffer.concat(chunks).toString('base64')}`;
}
