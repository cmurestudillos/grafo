/** Sirve a cada plugin su propio marco, aislado y sin acceso a la red. */
import { protocol } from 'electron';
import { PLUGIN_SCHEME } from '../../shared/plugins';
import bootstrap from './frame.js?raw';
import type { PluginStore } from './plugins';

const PAGE = `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <style>
      body {
        margin: 0;
        padding: 14px;
        background: var(--paper);
        color: var(--ink);
        font: 14px/1.5 var(--font-ui);
        overflow-wrap: anywhere;
      }
    </style>
    <script src="/grafo.js"></script>
  </head>
  <body></body>
</html>
`;

export function servePlugins(getRoot: () => string | null, plugins: PluginStore): void {
  protocol.handle(PLUGIN_SCHEME, async ({ url }) => {
    const { host, pathname } = new URL(url);
    const root = getRoot();
    const code = root === null ? null : await plugins.codeOf(root, host).catch(() => null);
    if (code === null) return new Response(null, { status: 404 });
    switch (pathname) {
      case '/':
        return respond(host, 'text/html; charset=utf-8', PAGE);
      case '/grafo.js':
        return respond(host, 'text/javascript; charset=utf-8', bootstrap);
      case '/main.js':
        return respond(host, 'text/javascript; charset=utf-8', new Uint8Array(code));
      default:
        return new Response(null, { status: 404 });
    }
  });
}

function respond(host: string, type: string, body: string | Uint8Array<ArrayBuffer>): Response {
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': [
        "default-src 'none'",
        `script-src ${PLUGIN_SCHEME}://${host}`,
        "style-src 'unsafe-inline'",
        'img-src data: blob:',
        'font-src data:',
        "form-action 'none'",
        "base-uri 'none'",
        'sandbox allow-scripts',
      ].join('; '),
    },
  });
}
