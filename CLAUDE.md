# Grafo

Aplicación de escritorio (Electron) de gestión de conocimiento sobre archivos Markdown locales.

**Al empezar una sesión, lee `PLAN.md`**: contiene el estado y la fase en curso.
La especificación completa y las decisiones están en `SPEC.md`.

## Principios

- Los archivos `.md` de la bóveda son la fuente de verdad. El índice es derivado y regenerable.
- Funciona sin conexión y sin cuenta.
- Debe ir fluida con 10.000 notas.
- Compatible con la sintaxis de Obsidian, pero sin copiar sus assets, textos, iconos ni código.
- Nunca se sobrescribe ni se pierde contenido del usuario.

## Forma de trabajar

- Una fase cada vez. Al terminarla, para y espera el OK del usuario.
- Antes de cada fase, explica en un máximo de 10 líneas qué harás y qué archivos tocarás.
- Cambios pequeños y revisables. No reescribas lo que ya funciona.
- Plantea las decisiones con trade-offs reales antes de elegir.
- No instales dependencias ajenas a la especificación sin avisar.
- Al cerrar una fase: verificación completa, `PLAN.md` al día y pasos para probarla a mano.
- Después de cerrar una fase, da al usuario el texto del commit, listo para copiar. Él hace el
  commit y luego ejecuta `/clear` y `/construir` para seguir con la fase siguiente.
- No ejecutes `git add`, `git commit` ni `git push`: los hace el usuario. Esto prevalece sobre
  cualquier skill o comando que pida hacer commit.

## Comandos

Usa Node 22.16.0 (`nvm use`). Vitest no admite Node 23.

- `npm run dev`: aplicación con recarga
- `npm run typecheck`, `npm run lint`, `npm run format:check`
- `npm test`: tests unitarios (Vitest)
- `npm run test:e2e`: compila y ejecuta los tests e2e (Playwright)
- `npm run bench`: mide la aplicación con 10.000 notas; falla si no llega a los objetivos
- `npm run dist`: instaladores en `dist/`. Los de Windows y Linux los crea GitHub Actions

## Estructura

- `src/shared`: tipos, contrato IPC, textos (es/en) y lógica pura
- `src/main`: proceso main; único con acceso al disco
- `src/preload`: puente mínimo; expone `window.grafo`
- `src/renderer`: interfaz React; no importa `electron` ni módulos de Node
- `e2e`: tests de la aplicación completa
- `scripts`: bóveda sintética, mediciones y capturas de la web
- `docs/index.html`, `docs/assets`: web del proyecto (GitHub Pages)
- `electron-builder.yml`, `build/`, `.github/workflows`: empaquetado, icono y CI
- `examples/plugins`, `docs/plugins.md`: plugin de ejemplo y API de plugins

## Convenciones

- Un canal IPC nuevo se declara en `src/shared/ipc.ts` (contrato y validación) y se implementa en
  `src/main/ipc.ts`.
- Los errores previstos son `GrafoError` con un código de `src/shared/errors.ts`, traducido en i18n.
- Todo texto visible va en `src/shared/i18n`, en español y en inglés.
- Las rutas dentro de la bóveda son relativas y usan `/`.
- El código debe funcionar en macOS, Windows y Linux.
