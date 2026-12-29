/** Color ya resuelto, venga como venga en el CSS del usuario, en `#rrggbb`. */
function inkColor(): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = getComputedStyle(document.body).color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function update(): void {
  const color = inkColor();
  if (color !== null) void window.grafo.invoke('window:style-buttons', color);
}

/** Los botones de la ventana los dibuja el sistema: aquí se ajustan al color y al zoom. */
export function styleWindowButtons(): () => void {
  let ratio = window.devicePixelRatio;
  const onResize = (): void => {
    // El zoom cambia la proporción de píxeles; un cambio de tamaño normal, no.
    if (window.devicePixelRatio === ratio) return;
    ratio = window.devicePixelRatio;
    update();
  };
  const dark = matchMedia('(prefers-color-scheme: dark)');
  update();
  dark.addEventListener('change', update);
  window.addEventListener('resize', onResize);
  return () => {
    dark.removeEventListener('change', update);
    window.removeEventListener('resize', onResize);
  };
}
