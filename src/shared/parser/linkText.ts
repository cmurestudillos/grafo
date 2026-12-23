/** Destino de un enlace, ya separado en sus partes. */
export interface LinkText {
  /** Nombre o ruta tal como se ha escrito. Vacío si apunta a la propia nota. */
  target: string;
  /** Encabezado, sin `#`. Los anidados conservan el separador: `Uno#Dos`. */
  heading: string | null;
  /** Identificador de bloque, sin `^`. */
  block: string | null;
  alias: string | null;
}

/** Interpreta lo que hay entre `[[` y `]]`. */
export function parseLinkText(content: string): LinkText {
  const pipe = content.indexOf('|');
  if (pipe === -1) return { ...splitSubpath(content), alias: null };
  // Dentro de una tabla el separador se escribe `\|`.
  const destination = content.slice(0, pipe).replace(/\\$/, '');
  return { ...splitSubpath(destination), alias: content.slice(pipe + 1).trim() || null };
}

/** Separa `nota#encabezado` y `nota#^bloque`. */
export function splitSubpath(destination: string): Omit<LinkText, 'alias'> {
  const hash = destination.indexOf('#');
  if (hash === -1) return { target: destination.trim(), heading: null, block: null };
  const target = destination.slice(0, hash).trim();
  const subpath = destination.slice(hash + 1).trim();
  return subpath.startsWith('^')
    ? { target, heading: null, block: subpath.slice(1) || null }
    : { target, heading: subpath || null, block: null };
}
