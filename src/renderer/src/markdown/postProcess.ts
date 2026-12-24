/** Paso de la nota ya pintada a HTML y vuelta, para los post-procesadores de los plugins. */
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { sanitizeHtml, type HastRoot } from './render';

/** Los enlaces, las fórmulas y demás van como elementos `grafo-*`. */
export function toHtml(tree: HastRoot): string {
  const options = { Fragment, jsx, jsxs, ignoreInvalidStyle: true };
  return renderToStaticMarkup(toJsxRuntime(tree, options) as ReactElement);
}

export const fromHtml = sanitizeHtml;
