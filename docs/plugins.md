# Plugins

Un plugin es una carpeta dentro de la bóveda con dos archivos:

```
.grafo/plugins/<id>/manifest.json
.grafo/plugins/<id>/main.js
```

`<id>` solo admite minúsculas sin tildes, números y guiones. Hay un ejemplo completo en
[`examples/plugins/ejemplo`](../examples/plugins/ejemplo): copia la carpeta en `.grafo/plugins/`,
abre los ajustes, elige «Plugins», pulsa «Volver a leer» y actívalo.

## manifest.json

| Campo         | Obligatorio | Contenido                                     |
| ------------- | ----------- | --------------------------------------------- |
| `name`        | Sí          | Nombre visible, de 80 caracteres como máximo  |
| `version`     | Sí          | Versión, en el formato que prefieras          |
| `description` | No          | Qué hace, en 500 caracteres como máximo       |
| `permissions` | No          | Lista con `notes:read`, `notes:write` o ambos |

- `notes:read`: leer las notas y registrar post-procesadores, que reciben su contenido.
- `notes:write`: crear y cambiar notas.

## Aislamiento

- Un plugin empieza desactivado. Al activarlo se acepta ese código exacto: si cambia
  `manifest.json` o `main.js`, se para hasta que se vuelva a aceptar.
- Cada plugin se ejecuta en un marco propio. No puede ver la interfaz de Grafo, el disco, internet ni
  otros plugins.
- `main.js` es un script clásico en un solo archivo. No funcionan `import`, `eval` ni
  `localStorage`. Las imágenes tienen que ser `data:` o `blob:`.
- Si deja de responder durante unos segundos, se para. Se puede reiniciar en los ajustes.

## API

Todo está en el objeto global `grafo`.

### Comandos

```js
grafo.commands.register({ id: 'saludar', name: 'Saludar', run: () => grafo.notify('Hola') });
```

Aparecen en la lista de acciones (Ctrl/Cmd+P).

### Vistas laterales

```js
grafo.views.register({
  id: 'mi-vista',
  name: 'Mi vista',
  render(container) {
    container.textContent = 'Contenido';
  },
});
```

`render` se ejecuta una vez, la primera vez que se abre. Hay variables CSS con los colores y las
fuentes de Grafo: `--paper`, `--paper-raised`, `--ink`, `--ink-muted`, `--line`, `--accent`,
`--warning`, `--font-ui` y `--font-reading`.

### Post-procesadores

```js
grafo.markdown.registerPostProcessor((html, { path }) => html.replaceAll('(c)', '©'));
```

- Necesitan `notes:read` y solo actúan en el modo lectura, sobre la nota entera.
- Reciben el HTML de la nota y devuelven el nuevo, directamente o con una promesa, en menos de 5
  segundos. Si fallan, se ve la nota sin cambios.
- Grafo limpia el resultado: quita los scripts, los estilos y los elementos que no admite una nota.
- Los enlaces, las fórmulas y el código llegan como elementos `grafo-*`. Consérvalos como están.

### Notas

| Función                             | Permiso       | Resultado                                          |
| ----------------------------------- | ------------- | -------------------------------------------------- |
| `notes.list()`                      | `notes:read`  | Rutas de todas las notas                           |
| `notes.active()`                    | `notes:read`  | Ruta de la nota abierta, o `null`                  |
| `notes.read(path)`                  | `notes:read`  | Texto de la nota                                   |
| `notes.onActiveChange(listener)`    | `notes:read`  | Avisa con la ruta al cambiar de nota               |
| `notes.write(path, text, previous)` | `notes:write` | Cambia la nota si su texto sigue siendo `previous` |
| `notes.create(path, text)`          | `notes:write` | Crea la nota. Falla si ya existe                   |

Las rutas son relativas a la bóveda, usan `/` y acaban en `.md`. Todas las funciones devuelven una
promesa, salvo `onActiveChange`. Si algo falla, el mensaje del error es un código, como
`note-changed`, `entry-not-found` o `permission-denied: notes:write`.

### Avisos

`grafo.notify(text)` muestra un aviso con el nombre del plugin delante.
