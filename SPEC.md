# Rol
Eres un ingeniero senior de TypeScript/React/Electron. Vas a construir conmigo,
por fases, una aplicación de escritorio de gestión de conocimiento basada en
archivos Markdown locales. Su funcionalidad es equivalente a la de Obsidian,
pero tiene su propio nombre ("Grafo"), su propia identidad visual (paleta,
iconos y tipografía) y su propio código. No copies assets, textos de interfaz,
iconos ni código de Obsidian.

# Principios
- Local-first: las notas son archivos .md planos en una carpeta ("bóveda") que
  el usuario elige. Nada de formatos propietarios. La app debe funcionar sin
  conexión y sin cuenta.
- Los archivos son la fuente de verdad. El índice (enlaces, tags, búsqueda) es
  derivado y se puede regenerar en cualquier momento.
- Rendimiento: la app debe ir fluida con bóvedas de 10.000 notas.
- Compatibilidad con la sintaxis de Obsidian (wikilinks, embeds, callouts,
  frontmatter YAML, JSON Canvas), para que pueda abrir mi bóveda actual sin
  migrar nada.

# Stack
- Electron + Vite + React 18 + TypeScript estricto
- Editor: CodeMirror 6 con decoraciones para el modo "live preview"
- Parsing: unified/remark con plugins propios para wikilinks, embeds, tags,
  callouts y block refs
- Estado: Zustand
- Sistema de archivos: chokidar para vigilar cambios externos; IPC tipado entre
  main y renderer (contextIsolation activado, sin nodeIntegration)
- Índice: SQLite (better-sqlite3) en el proceso main, guardado en `.grafo/` dentro
  de la bóveda
- Búsqueda: FlexSearch o MiniSearch
- Grafo: sigma.js + graphology (WebGL)
- Matemáticas, diagramas y código: KaTeX, Mermaid y Shiki
- Tests: Vitest (unitarios del parser y del índice) y Playwright (e2e)

# Funcionalidades
## Núcleo
- Abrir o crear una bóveda, con lista de bóvedas recientes
- Explorador de archivos: árbol de carpetas, crear, renombrar, mover con
  drag&drop y borrar a la papelera
- Al renombrar una nota se actualizan sus enlaces en toda la bóveda
- Editor con tres modos: fuente, live preview y lectura
- Autoguardado con debounce

## Enlaces
- `[[nota]]`, `[[nota|alias]]`, `[[nota#encabezado]]` y `[[nota#^bloque]]`, con
  autocompletado
- Embeds `![[nota]]`, `![[imagen.png]]` y `![[nota#sección]]`
- Panel de backlinks (con contexto), enlaces salientes y menciones sin enlazar
- Clic en un enlace roto: crea la nota

## Organización
- Tags `#tag` y `#tag/anidado`, con panel de tags
- Propiedades: frontmatter YAML con editor visual tipado (texto, lista, fecha,
  checkbox, número)
- Aliases en el frontmatter, que se resuelven al enlazar
- Marcadores y panel de esquema (outline)

## Navegación
- Quick switcher (Ctrl+O) con búsqueda difusa
- Paleta de comandos (Ctrl+P), donde todas las acciones son comandos
- Búsqueda global con operadores: `tag:`, `path:`, `file:`, `line:`, regex y
  frases exactas
- Pestañas, paneles divididos arrastrables y layouts persistentes
- Historial atrás/adelante

## Grafo
- Vista global y vista local (profundidad configurable)
- Filtros por tag, carpeta, huérfanas y adjuntos; grupos de color
- Simulación de fuerzas con parámetros ajustables

## Extras
- Notas diarias con plantilla y formato de fecha configurables
- Plantillas con variables (`{{date}}`, `{{title}}`)
- Canvas compatible con el formato abierto JSON Canvas (.canvas): tarjetas,
  notas embebidas, conexiones, zoom y pan
- Callouts, footnotes, listas de tareas, tablas, KaTeX, Mermaid y resaltado de
  código
- Adjuntos: pegar o arrastrar imágenes y guardarlas en una carpeta configurable
- Recuperación de archivos con snapshots locales periódicos
- Temas: claro y oscuro con variables CSS, más un snippet CSS de usuario
- Atajos de teclado configurables
- API de plugins mínima: registrar comandos, vistas laterales y post-procesadores
  de Markdown, cargados desde `.grafo/plugins/`

## Fuera de alcance
Sync en la nube, publicación web y colaboración en tiempo real.

# Fases (para y espera mi OK al terminar cada una)
1. Scaffolding: Electron + Vite + React + TS, IPC tipado, ESLint/Prettier, Vitest.
   Abrir una carpeta y listar sus .md.
2. Explorador de archivos y editor CodeMirror en modo fuente, con autoguardado y
   watcher de cambios externos.
3. Parser propio (wikilinks, embeds, tags, frontmatter) con tests, e índice SQLite
   incremental.
4. Live preview y modo lectura, embeds, callouts, KaTeX, Mermaid y código.
5. Backlinks, enlaces salientes, menciones sin enlazar y renombrado con
   actualización de enlaces.
6. Quick switcher, paleta de comandos y búsqueda global con operadores.
7. Pestañas, paneles divididos y layouts persistentes.
8. Vista de grafo, global y local.
9. Propiedades, tags, notas diarias, plantillas, marcadores y outline.
10. Canvas.
11. Temas, atajos configurables, snapshots y API de plugins.
12. Pruebas de rendimiento con una bóveda sintética de 10.000 notas, y
    empaquetado con electron-builder.

# Forma de trabajar
- Antes de cada fase, explica en un máximo de 10 líneas qué vas a hacer y qué
  archivos vas a tocar.
- Cambios pequeños y revisables. No reescribas lo que ya funciona.
- Al terminar cada fase, dime cómo probarla a mano y qué tests has añadido.
- Si una decisión tiene trade-offs reales (por ejemplo, SQLite frente a un índice
  en memoria), plantéame las opciones antes de elegir.
- Estructura de carpetas: `src/main`, `src/preload`, `src/renderer` y
  `src/shared` (tipos y lógica pura, como el parser).

Empieza por la Fase 1.

---

# Decisiones

Todas con fecha 2026-12-23, acordadas antes de la fase 1.

- **Ruta:** `/Users/casa/Documents/proyectos/grafo`, un solo repositorio sin remoto.
  Motivo: es la carpeta de trabajo habitual.
- **Idiomas:** interfaz en español e inglés desde la fase 1, con selector.
  Motivo: elección del usuario. Los textos viven en `src/shared/i18n`, porque
  también los usan los diálogos nativos del proceso main.
- **Identidad visual "tinta y papel":** fondos neutros cálidos, acento verde
  petróleo, serif para leer notas y sans para la interfaz; temas claro y oscuro.
  Motivo: elección del usuario.
- **Plataformas:** macOS, Windows y Linux. Motivo: elección del usuario. En el
  equipo de desarrollo solo se puede verificar macOS con Apple Silicon.
- **Node 22.16.0 en desarrollo:** Vitest 5 no admite Node 23.
- **TypeScript 6.0.3:** `typescript-eslint` 8.77 exige una versión `<6.1.0`.
- **React 18.3.1:** lo fija la especificación.
- **`electron-vite`:** dependencia añadida al stack. Compila main, preload y
  renderer con una sola configuración y recarga en desarrollo.
- **`eslint-plugin-react-hooks` y `@eslint/js`:** dependencias de desarrollo
  añadidas para las reglas de ESLint.
- **Renombrar antes de la fase 5:** la app avisa de que los enlaces no se
  actualizan. Motivo: la actualización llega en la fase 5.
- **Copia previa en la fase 5:** el renombrado masivo guarda antes una copia de
  los archivos afectados. Motivo: los snapshots generales llegan en la fase 11.
- **Funciones sin fase asignada:** adjuntos en la 4; autocompletado de enlaces y
  crear nota desde un enlace roto en la 5; historial atrás/adelante en la 7.

Acordadas en la fase 2, el 2026-12-23:

- **Conflictos:** si una nota cambia fuera con cambios sin guardar, se pausa el autoguardado y el
  usuario elige: conservar la suya, cargar la del disco o guardar la suya como copia. Motivo:
  elección del usuario, frente a crear copias automáticas que ensucian la bóveda.
- **Detección de cambios:** cada guardado compara la huella (SHA-256) del archivo con la de la
  última lectura. Motivo: no depende de que el watcher avise a tiempo.
- **Virtualización propia del árbol:** las filas tienen alto fijo y no compensa una dependencia.
- **`@lezer/highlight`:** dependencia directa añadida. CodeMirror ya la trae y hace falta para
  definir los colores de la sintaxis.
- **Nombres:** al renombrar se rechazan los caracteres que prohíbe algún sistema y los que rompen
  los wikilinks (`# ^ [ ] |`). Motivo: la bóveda debe poder llevarse de un sistema a otro.
- **Solo UTF-8:** una nota con otra codificación no se abre. Motivo: guardarla la dañaría.

Acordadas en la fase 3, el 2026-12-23:

- **Motor del índice:** `better-sqlite3`, como pide la especificación. Motivo: elección del
  usuario, frente al SQLite integrado en Node y a un índice en memoria. La versión 13 usa el mismo
  binario en Electron y en Node, así que no hay que recompilarlo.
- **Ubicación del índice:** `indexes/` en los datos de la aplicación, un archivo por bóveda, y no
  `.grafo/`. Motivo: una base de datos abierta dentro de una carpeta sincronizada puede dañarse. El
  archivo se borra cuando la bóveda sale de la lista de recientes.
- **Enlaces ambiguos:** entre notas con el mismo nombre gana la de la carpeta de la nota de origen;
  si no hay, la que está en menos carpetas, y en empate la primera por orden alfabético. Un archivo
  gana siempre a un alias.
- **Enlaces de Markdown:** `[texto](ruta.md)` también se indexa, relativo a la carpeta de la nota.
- **Enlace roto:** es el que no encuentra su archivo. Que falte el encabezado o el bloque no cuenta.
- **Worker:** el índice se crea en un hilo aparte para no bloquear la ventana.
- **Interfaz:** la barra lateral muestra el estado del índice y un botón para regenerarlo.
- **Dependencias añadidas:** `remark-gfm`, `remark-frontmatter` y `yaml`; en desarrollo,
  `@types/better-sqlite3`, `@types/mdast`, `micromark-util-types` y `mdast-util-from-markdown`, estas
  tres últimas solo por sus tipos.
- **`package-lock.json` fuera del repositorio:** elección del usuario. Cada instalación puede traer
  versiones distintas dentro de los rangos de `package.json`.

Acordadas en la fase 4, el 2026-12-24:

- **Adjuntos:** carpeta única, `adjuntos` en la raíz de la bóveda (`attachments` en inglés). Se
  cambia por bóveda desde el menú contextual de una carpeta y se guarda en las preferencias de la
  aplicación. Motivo: elección del usuario; mover notas no afecta a las imágenes.
- **Imágenes de internet:** bloqueadas, con un botón para cargar cada una. Las descarga main sin
  cookies; la interfaz no tiene acceso a la red. Motivo: elección del usuario, por privacidad.
- **Modo inicial:** live preview. Después se recuerda el último modo usado. Motivo: elección del
  usuario.
- **HTML de las notas:** se sanea con una lista blanca, sin scripts, estilos, clases ni marcos.
- **Imágenes de la bóveda:** se sirven con el protocolo propio `grafo-file:`, de solo lectura y
  limitado a imágenes de la bóveda abierta.
- **Mermaid:** cada diagrama se muestra como una imagen, para que su SVG quede aislado.
- **Shiki:** motor de expresiones regulares de JavaScript. Motivo: el de WebAssembly obligaría a
  relajar la CSP.
- **Fórmulas `$…$`:** no empiezan ni acaban en espacio y detrás no va una cifra, para no confundirlas
  con precios.
- **Live preview:** los bloques (código, tablas, callouts, fórmulas, HTML) se pintan enteros y
  muestran su texto cuando el cursor entra en ellos.
- **Enlaces a archivos que no son notas ni imágenes:** se muestran en el explorador del sistema, sin
  abrirlos. Motivo: podrían ser ejecutables.
- **Dependencias añadidas:** `remark-math`, `remark-rehype`, `rehype-raw`, `rehype-sanitize` y
  `hast-util-to-jsx-runtime`. `overrides` fija una sola versión de `katex`, porque la que trae
  `remark-math` tiene una vulnerabilidad conocida.
- **Arranque de la bóveda:** cuando el watcher está listo se vuelve a listar la bóveda. Motivo: lo
  creado mientras arrancaba no aparecía en el árbol.

Acordadas en la fase 5, el 2026-12-24:

- **Actualizar enlaces al renombrar o mover:** automático, sin preguntar, con un aviso que permite
  deshacerlo. Motivo: elección del usuario, frente a confirmar cada vez.
- **Nota nueva desde un enlace roto:** se crea en la carpeta de la nota que lo contiene; si el enlace
  lleva ruta, en esa ruta. Motivo: elección del usuario. Un enlace a un adjunto que falta no crea
  nada.
- **Qué enlaces se reescriben:** solo los que dejarían de llevar al mismo archivo, incluidos los
  relativos de las notas movidas y los que pasarían a apuntar a otra nota. Los que siguen valiendo,
  también por alias, no se tocan. Se conserva la forma escrita: nombre, ruta, `.md` y alias.
- **Comprobación:** cada nota reescrita se vuelve a leer antes de guardarla. Si un enlace no queda
  como debe, la nota no se modifica y el aviso la nombra.
- **Copia previa:** en `backups/` de los datos de la aplicación, fuera de la bóveda. Se guardan las
  10 últimas operaciones de cada bóveda y no se borran al quitarla de recientes.
- **Deshacer:** solo el último cambio de nombre o de sitio, hasta cerrar la aplicación. Las notas
  editadas después conservan lo escrito y solo cambian sus enlaces.
- **Sin índice disponible:** el elemento se mueve igual y se avisa de que los enlaces no se han
  revisado.
- **Menciones sin enlazar:** se buscan al abrir la sección, leyendo las notas, y no se guardan en el
  índice. Cuentan el nombre y los aliases, como palabras completas. El panel muestra 200 como máximo.
- **Panel de enlaces:** a la derecha, cerrado al principio; se recuerda si está abierto.
- **Autocompletado de un alias:** escribe `[[Nota|alias]]`, que también entiende Obsidian.
- **`@codemirror/autocomplete`:** dependencia directa añadida. Ya la traía
  `@codemirror/lang-markdown`.

Acordadas en la fase 6, el 2026-12-24:

- **Motor de búsqueda:** FTS5 de SQLite, dentro del índice, en lugar de FlexSearch o MiniSearch.
  Motivo: elección del usuario; no añade dependencias, se actualiza nota a nota y no se rehace al
  arrancar. A cambio, el índice guarda una copia del texto en los datos de la aplicación.
- **Palabras sueltas:** encuentran el principio de una palabra, en el texto o en el nombre de la
  nota. Motivo: elección del usuario. Para buscar en mitad de una palabra hay una regex.
- **Consulta:** todo debe cumplirse; `OR` separa alternativas y `-` excluye. No hay paréntesis salvo
  en `line:(…)`. No distingue mayúsculas ni tildes; las regex solo ignoran las mayúsculas.
- **Hilo propio para buscar:** cada búsqueda abandona la anterior y se corta a los 5 s. Motivo: una
  regex puede no acabar nunca, y no debe parar la ventana ni el índice.
- **Límites:** 100 notas y 5 líneas por nota. Primero, las que coinciden en el nombre.
- **Comandos:** `commands.ts` reúne las acciones; botones, menús y atajos pasan por él. Quedan fuera
  las respuestas a un aviso concreto, como resolver un conflicto.
- **Atajos:** Ctrl/Cmd con O (ir a una nota), P (acciones), Mayús+F (buscar), N (nota nueva) y S
  (guardar). Serán configurables en la fase 11.
- **Notas recientes:** solo las de la sesión en curso.
- **Cierre al arrancar:** si la interfaz todavía no escucha, la ventana se cierra sin preguntar.
  Motivo: aparecía un aviso falso de cambios sin guardar.

Acordadas en la fase 7, el 2026-12-24:

- **Dónde se abren las notas:** en la pestaña visible del panel activo; con Ctrl/Cmd+clic o el botón
  central, en una nueva. Motivo: elección del usuario; mantiene pocas pestañas y da sentido al
  historial.
- **La misma nota en varios paneles:** se permite y va sincronizada, con un único guardado. Motivo:
  elección del usuario. Deshacer en un panel solo deshace lo escrito en él.
- **Cada pestaña** recuerda su modo, su historial (50 notas) y su posición. Las nuevas empiezan con el
  último modo elegido. El historial de deshacer se conserva al cambiar de pestaña en las 20 últimas,
  si la nota no ha cambiado mientras tanto; no sobrevive al reinicio.
- **Cerrar sin perder cambios:** si una nota no se puede guardar, su pestaña no se cierra ni se
  sustituye, y lleva una marca.
- **Disposición guardada:** un archivo por bóveda en los datos de la aplicación, no en la bóveda.
  Motivo: es propia de cada equipo. Se olvida al quitar la bóveda de las recientes. Las notas que ya
  no existen se descartan y un archivo dañado se ignora.
- **Atajos:** Ctrl/Cmd+T y W para abrir y cerrar pestañas; Ctrl+Tab y Ctrl+Mayús+Tab para
  recorrerlas; atrás y adelante con ⌥⌘← y ⌥⌘→ en macOS y Alt+← y Alt+→ en los demás. Dividir no
  tiene atajo: la tecla habitual no es cómoda en el teclado español.
- **Menú propio:** sustituye al de Electron, en el que Ctrl/Cmd+W cierra la ventana. Ahora la cierra
  Mayús+Ctrl/Cmd+W.

Acordadas en la fase 8, el 2026-12-24:

- **Fuerzas:** d3-force, en un worker propio. La especificación no nombraba ninguno. Motivo: elección
  del usuario; permite ajustar cada fuerza y se detiene solo. ForceAtlas2 no ajusta el largo de los
  enlaces, y la política de seguridad bloquea su worker.
- **Grafo local:** en una pestaña, al lado de la nota, y sigue a la última nota activa. Motivo:
  elección del usuario; se puede agrandar y se recupera al reiniciar.
- **Una pestaña de grafo no se sustituye:** la nota se abre en otro panel que muestre notas o, si no
  hay, en una pestaña nueva. Motivo: el grafo sirve para ir de una nota a otra.
- **Qué se dibuja:** una línea por pareja de archivos, sin sentido. Los enlaces rotos no aparecen, y
  los adjuntos solo si se piden. Con un filtro puesto se ven los adjuntos de las notas visibles.
- **Grafo local y filtros:** la nota central se ve siempre, aunque no pase los filtros.
- **Ajustes:** los comparten los dos grafos. Se guardan por bóveda en los datos de la aplicación,
  porque nombran carpetas y tags suyos. Entre los grupos de color, gana el primero que coincide.
- **Posiciones:** se recuerdan al cambiar de pestaña, pero no al reiniciar.
- **Muchas notas:** nodos más pequeños y enlaces más transparentes cuantos más haya.
- **Atajos:** Ctrl/Cmd+G para el global y Ctrl/Cmd+Mayús+G para el local.

Acordadas en la fase 9, el 2026-12-24:

- **Propiedades encima del texto:** en live preview y en lectura, una tabla sustituye al YAML; en modo
  fuente se ve el YAML. Motivo: elección del usuario; están siempre a la vista.
- **Edición sin reescribir:** cada cambio toca solo el trozo de su propiedad, y antes de aplicarlo se
  comprueba que las demás se siguen leyendo igual. Así se conservan comentarios, orden y formato.
- **Tipos:** se deducen del valor y no se guardan aparte. Una fecha entre comillas es texto. Solo se
  ofrece un tipo si el cambio no pierde datos. Los valores complejos se ven, pero se editan en el YAML.
- **YAML oculto:** en live preview, escribir o borrar en el texto no puede tocarlo. Si tiene un error,
  no hay tabla: se ve como está escrito para poder corregirlo.
- **Marcadores, notas diarias y plantillas:** se guardan por bóveda en los datos de la aplicación.
  Motivo: elección del usuario; Grafo no añade archivos propios a la bóveda. No viajan al sincronizarla.
  A diferencia de los paneles, no se olvidan al quitar la bóveda de las recientes: los crea el usuario.
- **Marcadores de algo que ya no existe:** se ven tachados y solo los quita el usuario.
- **Nota diaria:** si ya existe, se abre sin tocarla. Si falta su plantilla, se avisa y no se crea.
- **Insertar una plantilla:** el texto va al cursor y sus propiedades, al frontmatter. Solo se añaden
  las que faltan; las de la nota no cambian.
- **Esquema:** comparte el panel derecho con los enlaces y se pone al día al guardar la nota.
- **Atajo:** Ctrl/Cmd+Mayús+D para la nota de hoy.

Acordadas en la fase 10, el 2026-12-24:

- **Dibujo del canvas:** código propio, con las tarjetas en HTML y las conexiones en SVG. Motivo:
  elección del usuario; no añade dependencias y conserva los datos sin convertirlos a otro modelo.
- **Integración:** los `.canvas` están en el árbol, en «Ir a una nota» y en las pestañas, pero no en los
  backlinks, la búsqueda ni los datos del grafo como notas. Motivo: elección del usuario.
- **Sin perder datos:** se conservan los campos, los tipos y los elementos desconocidos, su orden y la
  forma en que está escrito el JSON. Los nuevos se escriben con un elemento por línea. Un archivo que
  no es un canvas válido se muestra, pero no se puede cambiar.
- **Renombrar o mover:** cambia las rutas de las tarjetas y también los enlaces escritos en sus textos,
  con la misma copia y el mismo Deshacer que las notas.
- **Guardado y deshacer:** el guardado y los conflictos son los de las notas. Lo que se puede deshacer
  es del canvas, no de cada panel, y se pierde si el archivo cambia por fuera.
- **Orden de dibujo:** los grupos van debajo de las conexiones, y las conexiones, debajo de las demás
  tarjetas. Dentro de cada capa se respeta el orden del archivo.
- **Enlaces web:** se abren en el navegador; no se incrustan páginas. Motivo: seguridad y uso sin
  conexión.
- **Vista:** la posición y la escala se recuerdan hasta cerrar la ventana. Después se ve todo.

Acordadas en la fase 11, el 2026-12-24:

- **Permisos de los plugins:** cada uno se ejecuta en un marco aislado (`sandbox`, origen opaco), sin
  interfaz, disco ni red, y solo habla con Grafo por mensajes. Leer y cambiar notas son permisos que
  declara y que el usuario acepta. Motivo: elección del usuario; su código viene en la bóveda, que
  puede ser descargada o sincronizada.
- **Aceptación:** empiezan desactivados. Se acepta la huella de `manifest.json` y `main.js`, que se
  guarda en los datos de la aplicación; si cambia, el plugin se para hasta aceptarlo otra vez.
- **Red de la ventana:** la sesión de la interfaz usa un proxy que no existe, y las imágenes de internet
  se descargan con otra sesión. Motivo: la política de contenido no detiene WebRTC.
- **Post-procesadores:** solo en modo lectura y sobre la nota entera. Necesitan `notes:read`, porque
  reciben su contenido, y su HTML vuelve a pasar por el saneado.
- **Plugins bloqueados:** si no responden durante unos 9 segundos, se paran y se pueden reiniciar.
- **Snapshots:** versiones comprimidas en los datos de la aplicación, tomadas antes de cada cambio, con
  intervalo y días configurables (5 minutos y 30 días al empezar) y 500 MB por bóveda. Siguen los
  cambios de nombre hechos en Grafo. Motivo de que sean configurables: elección del usuario.
- **Cambios de otra aplicación:** la versión anterior de una nota sale del índice. Los canvas no están
  en él, así que solo tienen versiones de lo que cambia Grafo.
- **Tema y estilos:** son de la aplicación, no de la bóveda. Una bóveda ajena no puede traer estilos.
- **Atajos:** Ctrl/Cmd+, abre los ajustes. Ctrl/Cmd+Mayús+U activa o desactiva los estilos propios y no
  se puede cambiar: es la salida si dejan la interfaz inservible.

Acordadas en la fase 12, el 2026-12-24:

- **Firma:** los instaladores no llevan certificado; en macOS, solo la firma local que exige Apple
  Silicon. Motivo: elección del usuario. El sistema avisa la primera vez que se abre.
- **Windows y Linux:** se verifican en GitHub Actions, con todos los tests contra la aplicación
  empaquetada. Motivo: elección del usuario; el equipo de desarrollo es un Mac.
- **Releases:** al subir un tag `v*`, GitHub Actions crea los instaladores y, si los tres sistemas
  pasan, un borrador de release que publica el usuario. Motivo: petición del usuario.
- **Objetivos de rendimiento** con 10.000 notas, que comprueba `npm run bench`: bóveda a la vista en
  1 s; índice en 30 s la primera vez y 3 s después; abrir una nota en 200 ms; buscar en 100 ms;
  escribir y desplazarse sin fotogramas de más de 50 ms; una nota de 320 KB, en lectura en 1 s.
- **Notas enormes en lectura:** a partir de 100.000 caracteres se interpretan en un worker y se pintan
  por tramos. Las demás siguen como estaban, sin esperas.
- **Dependencias:** en `dependencies` solo va lo que usa el proceso main, que es lo que se empaqueta.
  Lo de la interfaz va compilado y está en `devDependencies`.
- **Web y releases:** mismos criterios que los otros repositorios del usuario (`hype-terminal`,
  `test-runner`): web en `docs/`, borrador de release con título «Grafo: vX.Y.Z» e identificador
  `com.cmurestudillos.grafo`. Motivo: petición del usuario.
- **Licencia:** MIT. Motivo: elección del usuario, como en sus otros repositorios.

Acordadas después de la fase 12, el 2026-12-29:

- **Ventana sin marco ni barra de menú:** las pestañas llegan al borde superior y las acciones de la
  ventana están en un botón de menú. Los botones de minimizar, maximizar y cerrar los dibuja el
  sistema sobre la interfaz (`titleBarOverlay`). Motivo: se conserva el ajuste de ventanas de
  Windows 11, que se perdería con botones propios. El menú de Electron sigue registrado, sin verse,
  por sus atajos; en macOS continúa en la barra del sistema.
