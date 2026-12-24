# Grafo

Aplicación de escritorio para gestionar conocimiento en archivos Markdown locales. Tus notas son
archivos `.md` normales en una carpeta tuya: funciona sin conexión y sin cuenta, y es compatible
con la sintaxis de Obsidian.

## Instalar

Los instaladores se crean con `npm run dist` y quedan en `dist/`. También los crea GitHub Actions
con cada push a `main`: están en la ejecución, en «Artifacts».

| Sistema               | Archivo                                     |
| --------------------- | ------------------------------------------- |
| macOS (Apple Silicon) | `Grafo-<versión>-mac-arm64.dmg`             |
| macOS (Intel)         | `Grafo-<versión>-mac-x64.dmg`               |
| Windows               | `Grafo-<versión>-win-x64.exe`               |
| Linux                 | `Grafo-<versión>-linux-*.AppImage` o `.deb` |

Los instaladores no llevan un certificado de firma. Si te fías de su origen, la primera vez:

- **macOS:** abre Grafo, cierra el aviso y pulsa «Abrir igualmente» en Ajustes del Sistema,
  Privacidad y seguridad.
- **Windows:** en el aviso de SmartScreen, pulsa «Más información» y «Ejecutar de todas formas».

## Publicar una versión

1. Cambia `version` en `package.json` y haz commit.
2. Crea el tag con la misma versión y súbelo: `git tag v0.1.0 && git push origin v0.1.0`.
3. Si los tests pasan en los tres sistemas, GitHub Actions crea un borrador de release con los
   instaladores. Revísalo en «Releases» y pulsa «Publish release».

## Desarrollo

Requiere Node 22.16.0 (`nvm use`).

```sh
npm install
npm run dev       # aplicación con recarga
npm test          # tests unitarios
npm run test:e2e  # tests de la aplicación completa
npm run bench     # mide la aplicación con 10.000 notas
npm run dist      # instaladores para este sistema
```

Con `GRAFO_APP=<ejecutable>`, Playwright y `scripts/bench.mjs` usan una aplicación empaquetada.

- Plugins: [`docs/plugins.md`](docs/plugins.md)
- Especificación y decisiones: [`SPEC.md`](SPEC.md)
- Estado del proyecto: [`PLAN.md`](PLAN.md)
