import { Facet } from '@codemirror/state';

/** Ruta de la nota abierta: de ella dependen los enlaces. */
export const notePath = Facet.define<string, string>({ combine: (values) => values[0] ?? '' });
