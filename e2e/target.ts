/** Qué se prueba: lo compilado en `out` o, con `GRAFO_APP`, la aplicación empaquetada. */
const executable = process.env['GRAFO_APP'];

/** Las máquinas Linux de GitHub no tienen tarjeta gráfica: el grafo se dibuja por software. */
const graphics =
  process.env['CI'] !== undefined && process.platform === 'linux'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : [];

export const target =
  executable === undefined
    ? { args: ['.', ...graphics] }
    : { args: graphics, executablePath: executable };
