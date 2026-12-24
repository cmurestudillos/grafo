# Plan de Grafo

Estado del proyecto entre sesiones. Especificación y decisiones: `SPEC.md`.

## Fase 1. Scaffolding

- [x] Electron, Vite, React y TypeScript estricto
- [x] IPC tipado y validado
- [x] ESLint, Prettier, Vitest y Playwright
- [x] Abrir, crear y recordar bóvedas
- [x] Listar los `.md`
- [x] Interfaz en español e inglés, con temas claro y oscuro del sistema

Terminada cuando: se abre una carpeta, se ven sus notas y pasan todas las verificaciones.

## Fase 2. Explorador y editor

- [x] Árbol de carpetas virtualizado: crear, renombrar, mover y borrar a la papelera
- [x] Aviso de que renombrar o mover todavía no actualiza enlaces
- [x] CodeMirror en modo fuente
- [x] Autoguardado con debounce y escritura atómica
- [x] Watcher de cambios externos y conflictos con cambios sin guardar

Terminada cuando: se edita una nota sin perder datos, también si cambia desde fuera.

## Fase 3. Parser e índice

- [x] Wikilinks, embeds, tags, block refs, callouts y frontmatter, con tests
- [x] Índice incremental y regenerable
- [x] Resolución de enlaces y aliases

Terminada cuando: el índice coincide con los archivos tras cambios y tras regenerarlo.

## Fase 4. Live preview y lectura

- [x] Modos live preview y lectura
- [x] Embeds, callouts, footnotes, tareas y tablas
- [x] KaTeX, Mermaid y Shiki
- [x] Adjuntos: pegar y arrastrar imágenes
- [x] HTML de las notas saneado

Terminada cuando: una nota de muestra con toda la sintaxis se ve bien en los tres modos.

## Fase 5. Enlaces

- [ ] Distinguir los enlaces rotos también en live preview
- [ ] Backlinks con contexto, enlaces salientes y menciones sin enlazar
- [ ] Autocompletado de enlaces y crear nota desde un enlace roto
- [ ] Renombrar y mover con actualización de enlaces y copia previa

Terminada cuando: renombrar una nota no deja enlaces rotos y se puede deshacer.

## Fase 6. Navegación y búsqueda

- [ ] Quick switcher y paleta de comandos
- [ ] Búsqueda global con operadores, regex y frases exactas

Decisiones pendientes: FlexSearch, MiniSearch o FTS5 de SQLite.

Terminada cuando: todas las acciones son comandos y la búsqueda cubre los operadores.

## Fase 7. Pestañas y paneles

- [ ] Pestañas y paneles divididos arrastrables
- [ ] Layouts persistentes
- [ ] Historial atrás/adelante

Terminada cuando: al reiniciar se recupera la disposición anterior.

## Fase 8. Grafo

- [ ] Vista global y local
- [ ] Filtros, grupos de color y parámetros de fuerzas

Terminada cuando: el grafo refleja el índice y responde con fluidez.

## Fase 9. Organización

- [ ] Editor de propiedades y panel de tags
- [ ] Notas diarias y plantillas
- [ ] Marcadores y outline

Terminada cuando: editar propiedades conserva el resto del frontmatter.

## Fase 10. Canvas

- [ ] Lectura y escritura de JSON Canvas
- [ ] Tarjetas, notas embebidas, conexiones, zoom y pan

Terminada cuando: un `.canvas` existente se abre y se guarda sin perder datos.

## Fase 11. Personalización

- [ ] Temas y snippet CSS
- [ ] Atajos configurables
- [ ] Snapshots y recuperación
- [ ] API de plugins

Decisiones pendientes: permisos de los plugins, porque ejecutan código guardado en la bóveda.

Terminada cuando: un plugin de ejemplo registra un comando, una vista y un post-procesador.

## Fase 12. Rendimiento y empaquetado

- [ ] Bóveda sintética de 10.000 notas y mediciones
- [ ] Modo lectura con notas enormes: una de 320 KB, con 4.000 tablas y fórmulas, tarda unos 8 s
- [ ] electron-builder para macOS, Windows y Linux

Decisiones pendientes: firma de los instaladores; cómo verificar Windows y Linux.

Terminada cuando: hay instaladores y se cumplen los objetivos de rendimiento.
