# Grafo

<img src="build/icon.png" alt="" width="128" />

Aplicación de escritorio para gestionar conocimiento en archivos Markdown locales. Tus notas son
archivos `.md` normales en una carpeta tuya: funciona sin conexión y sin cuenta, y es compatible
con la sintaxis de Obsidian.

**Web y descargas:** https://cmurestudillos.github.io/grafo/

![Grafo con una nota abierta](docs/assets/screenshots/01-nota.png)

| Grafo                                          | Canvas                                           |
| ---------------------------------------------- | ------------------------------------------------ |
| ![Grafo](docs/assets/screenshots/02-grafo.png) | ![Canvas](docs/assets/screenshots/03-canvas.png) |

## Instalar

Descarga el archivo de tu sistema desde la web o desde «Releases».

| Sistema               | Archivo                             |
| --------------------- | ----------------------------------- |
| macOS (Apple Silicon) | `Grafo-<versión>-arm64.dmg`         |
| macOS (Intel)         | `Grafo-<versión>-x64.dmg`           |
| Windows               | `Grafo-Setup-<versión>.exe`         |
| Linux                 | `Grafo-<versión>.AppImage` o `.deb` |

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
npm run dist      # instaladores para este sistema, en dist/
```

Con `GRAFO_APP=<ejecutable>`, Playwright y `scripts/bench.mjs` usan una aplicación empaquetada.

- Plugins: [`docs/plugins.md`](docs/plugins.md)
- Especificación y decisiones: [`SPEC.md`](SPEC.md)
- Estado del proyecto: [`PLAN.md`](PLAN.md)

## Licencia

[MIT](LICENSE)
