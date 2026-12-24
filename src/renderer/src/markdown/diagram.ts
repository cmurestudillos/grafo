/** Diagramas con Mermaid. Se carga solo cuando hay un diagrama que mostrar. */
import mermaid from 'mermaid';

export interface Diagram {
  /** Va en una `<img>`: así el SVG queda aislado de la página. */
  url: string;
  width: number;
  height: number;
}

export async function renderDiagram(code: string, isDark: boolean): Promise<Diagram> {
  const { svg, width, height } = await mermaid.render('grafo-diagram', code, {
    config: { securityLevel: 'strict', theme: isDark ? 'dark' : 'default' },
  });
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height };
}
