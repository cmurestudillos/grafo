import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './render';

const html = (text: string): string => {
  const tree = renderMarkdown(text, { footnotes: 'Notas al pie', footnoteBack: 'Volver' });
  return renderToStaticMarkup(toJsxRuntime(tree, { Fragment, jsx, jsxs }) as ReactElement);
};

describe('saneado', () => {
  it.each([
    ['<script>alert(1)</script>', /script|alert/],
    ['<img src="x.png" onerror="alert(1)">', /onerror|alert/],
    ['<div style="position:fixed" class="notice" onclick="x()">a</div>', /style|class|onclick/],
    ['<iframe src="https://e.com"></iframe>', /iframe/],
    ['<svg onload="alert(1)"></svg>', /svg|alert/],
    ['<style>body{display:none}</style>', /<style/],
    ['<a href="javascript:alert(1)">a</a>', /javascript/],
    ['[a](javascript:alert(1))', /javascript/],
    ['[a](file:///etc/passwd)', /file:/],
    ['![a](data:text/html,x)', /data:text/],
    ['<picture><source srcset="https://e.com/x.png"></picture>', /srcset|e\.com/i],
    ['<form action="https://e.com"><button>a</button></form>', /form|button/],
    ['<meta http-equiv="refresh" content="0;url=https://e.com">', /meta/],
    ['<video src="https://e.com/a.mp4"></video>', /video|e\.com/],
  ])('limpia %s', (text, forbidden) => {
    expect(html(`antes\n\n${text}\n\ndespués`)).not.toMatch(forbidden);
    expect(html(`antes\n\n${text}\n\ndespués`)).toMatch(/antes.*después/s);
  });

  it('conserva el HTML inofensivo', () => {
    expect(html('a <kbd>Ctrl</kbd> <mark>b</mark>')).toContain('<kbd>Ctrl</kbd> <mark>b</mark>');
  });

  it('un `id` de la nota no puede suplantar a los de la interfaz', () => {
    expect(html('<p id="root">a</p>')).toContain('id="user-content-root"');
  });
});

describe('sintaxis de las notas', () => {
  it('pinta enlaces, embeds y tags', () => {
    expect(html('[[a#b#c]]')).toContain(
      '<grafo-link data-target="a" data-heading="b#c">a › b › c</grafo-link>',
    );
    expect(html('[[a|otro]] #x')).toMatch(/>otro<\/grafo-link> <grafo-tag>#x<\/grafo-tag>/);
    expect(html('![[f.png|300]]')).toBe(
      '<grafo-paragraph data-line="1"><grafo-embed data-target="f.png" data-alias="300"></grafo-embed></grafo-paragraph>',
    );
    expect(html('[[ ]]')).toContain('[[ ]]');
  });

  it('pinta callouts con formato en el título', () => {
    const callout = html('> [!Warning]- Un **título**\n> cuerpo\n>\n> - lista');
    expect(callout).toContain('data-type="warning" data-fold="closed"');
    expect(callout).toContain(
      'data-fold="closed">Un <strong>título</strong></grafo-callout-title>',
    );
    expect(callout).toMatch(/<p>cuerpo<\/p>\s*<ul>/);
    expect(html('> [!tip]\n> a')).toContain('<grafo-callout-title>Tip</grafo-callout-title>');
    expect(html('> [!tip] Solo título')).toContain('Solo título</grafo-callout-title>');
    expect(html('> cita')).toContain('<blockquote');
  });

  it('numera las líneas de las tareas, también dentro de un callout', () => {
    expect(html('a\n\n- [ ] b\n- [x] c')).toMatch(
      /data-line="3"\/> b.*data-line="4" checked=""\/> c/s,
    );
    expect(html('> [!todo]\n> - [ ] b')).toMatch(/<input[^>]*data-line="2"/);
  });

  it('pinta notas al pie con enlaces de ida y vuelta', () => {
    const note = html('a[^1]\n\n[^1]: pie');
    expect(note).toContain('href="#fn-1" id="user-content-fnref-1"');
    expect(note).toContain('id="user-content-fn-1"');
    expect(note).toContain('Notas al pie');
  });

  it('distingue fórmulas en línea y centradas', () => {
    expect(html('$a$')).toContain('<grafo-math>a</grafo-math>');
    expect(html('x $$a$$ y')).toContain('<grafo-math data-display="true">a</grafo-math>');
    expect(html('$$\na\n$$')).toContain('<grafo-math data-display="true"');
    expect(html('de $5 a $10')).not.toContain('grafo-math');
  });

  it('conserva el código tal cual', () => {
    expect(html('```js\n\n<b> [[a]]\n```')).toBe(
      '<grafo-code data-lang="js" data-line="1">\n&lt;b&gt; [[a]]</grafo-code>',
    );
    expect(html('<b>a</b>\n\n```\n\n<i>\n```')).toContain('>\n&lt;i&gt;</grafo-code>');
  });

  it('oculta los identificadores de bloque y respeta los saltos de línea', () => {
    expect(html('uno\ndos ^abc')).toBe('<p data-line="1">uno<br/>dos</p>');
  });

  it('no muestra el frontmatter', () => {
    expect(html('---\na: 1\n---\nb')).toBe('<p data-line="4">b</p>');
  });
});
