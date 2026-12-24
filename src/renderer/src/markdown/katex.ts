/** Fórmulas con KaTeX. Se carga solo cuando hay una fórmula que mostrar. */
import katex from 'katex';
import 'katex/dist/katex.min.css';

export function renderMath(tex: string, host: HTMLElement, displayMode: boolean): void {
  katex.render(tex, host, {
    displayMode,
    // Un error se muestra en su sitio, en lugar de la fórmula.
    throwOnError: false,
    errorColor: 'var(--warning)',
    strict: 'ignore',
    // Sin órdenes que creen enlaces, clases o imágenes.
    trust: false,
    maxSize: 50,
  });
}
