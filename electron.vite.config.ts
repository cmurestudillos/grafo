import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: grafo-file:",
  "font-src 'self'",
  // Los plugins: ni ellos pueden llevar su marco a otra dirección.
  'frame-src grafo-plugin:',
].join('; ');

/** Solo en build: en desarrollo, la recarga de Vite necesita scripts en línea y WebSocket. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'grafo-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig({
  main: {},
  preload: {
    build: {
      rolldownOptions: {
        // Un preload con sandbox tiene que ser CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy()],
    resolve: {
      alias: {
        // Su versión para navegador usa `document`, que no existe en el worker del Markdown.
        'decode-named-character-reference': createRequire(import.meta.url).resolve(
          'decode-named-character-reference',
        ),
      },
    },
    // Las fuentes de KaTeX van en archivos: la CSP no admite fuentes `data:`.
    build: { assetsInlineLimit: 0, minify: true },
  },
});
