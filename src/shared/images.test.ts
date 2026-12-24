import { describe, expect, it } from 'vitest';
import {
  attachmentName,
  imageExtensionOf,
  imagePathOf,
  imageTypeOf,
  imageUrl,
  parseImageSize,
} from './images';

describe('imágenes de la bóveda', () => {
  it.each(['foto.png', 'con espacios/ñ #1 100%.JPG', 'a/b/c.svg'])(
    'la dirección de %s vuelve a su ruta',
    (path) => {
      expect(imagePathOf(imageUrl(path))).toBe(path);
    },
  );

  it.each([
    'grafo-file://vault/nota.md',
    'grafo-file://otro/foto.png',
    'https://vault/foto.png',
    'grafo-file://vault/a%00.png',
    'grafo-file://vault/%E0%A4%A.png',
    'no es una dirección',
  ])('rechaza %s', (url) => {
    expect(imagePathOf(url)).toBeNull();
  });

  it('reconoce los tipos', () => {
    expect(imageTypeOf('a/B.PNG')).toBe('image/png');
    expect(imageTypeOf('nota.md')).toBeNull();
    expect(imageExtensionOf('image/jpeg')).toBe('.jpg');
    expect(imageExtensionOf('text/html')).toBeNull();
  });

  it('lee el tamaño', () => {
    expect(parseImageSize('300')).toEqual({ width: 300 });
    expect(parseImageSize('300x200')).toEqual({ width: 300, height: 200 });
    expect(parseImageSize('un texto')).toBeNull();
    expect(parseImageSize(null)).toBeNull();
  });
});

describe('attachmentName', () => {
  const now = new Date(2026, 0, 2, 3, 4, 5);
  it('conserva los nombres válidos', () => {
    expect(attachmentName('Mi foto.v2.png', 'Imagen', now)).toBe('Mi foto.v2');
  });

  it.each(['image.png', '', '../../fuera.png', 'a#b.png', '.oculto.png'])(
    'usa la fecha en lugar de %j',
    (name) => {
      expect(attachmentName(name, 'Imagen', now)).toBe('Imagen 2026-01-02 030405');
    },
  );
});
