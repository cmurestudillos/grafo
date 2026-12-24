/* global grafo, document, DOMParser */
const WORDS_PER_MINUTE = 200;

const countWords = (text) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

// Un comando: aparece en la lista de acciones.
grafo.commands.register({
  id: 'contar',
  name: 'Contar las palabras de la nota',
  async run() {
    const path = await grafo.notes.active();
    if (path === null) grafo.notify('No hay ninguna nota abierta.');
    else grafo.notify(`${countWords(await grafo.notes.read(path))} palabras`);
  },
});

// Una vista: un botón en la barra lateral, con un contenedor propio.
grafo.views.register({
  id: 'estadisticas',
  name: 'Estadísticas',
  async render(container) {
    const summary = document.createElement('p');
    const current = document.createElement('p');
    container.append(summary, current);
    summary.textContent = `Notas en la bóveda: ${(await grafo.notes.list()).length}`;

    const show = async (path) => {
      const text = path === null ? null : await grafo.notes.read(path);
      current.textContent = text === null ? '' : `Palabras en ${path}: ${countWords(text)}`;
    };
    grafo.notes.onActiveChange(show);
    await show(await grafo.notes.active());
  },
});

// Un post-procesador: recibe y devuelve el HTML de la nota en modo lectura.
grafo.markdown.registerPostProcessor((html) => {
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
  const minutes = Math.max(1, Math.round(countWords(text) / WORDS_PER_MINUTE));
  return `<p><small>Lectura: ${minutes} min</small></p>${html}`;
});
