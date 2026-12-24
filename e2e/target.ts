/** Qué se prueba: lo compilado en `out` o, con `GRAFO_APP`, la aplicación empaquetada. */
const executable = process.env['GRAFO_APP'];

export const target =
  executable === undefined ? { args: ['.'] } : { args: [], executablePath: executable };
