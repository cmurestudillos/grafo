import { expect, it } from 'vitest';
import { fromHtml, toHtml } from './postProcess';
import { renderMarkdown } from './render';

const labels = { footnotes: 'Notas', footnoteBack: 'Volver' };
const NOTE = `# Título

Texto con **negrita**, [[Otra#Sección|enlace]], \`código\`, $x<1$ y #tag.[^1]

- [x] hecha

> [!info]- Aviso
> Dentro de \`\`

\`\`\`js
const a = '<b>&';
\`\`\`

| a | b |
| - | - |
| 1 | 2 |

![[imagen.png|200]]

[^1]: Pie con <mark>marca</mark>
`;

it('pasar por HTML no cambia la nota', () => {
  const html = toHtml(renderMarkdown(NOTE, labels));
  expect(html).toContain('<grafo-link data-target="Otra" data-heading="Sección">enlace');
  expect(toHtml(fromHtml(html))).toBe(html);
});

it('limpia lo que devuelve un plugin', () => {
  const html = toHtml(
    fromHtml(
      `<p onclick="x()" style="color:red">a<script>x()</script></p><iframe src="https://e.com"></iframe>
       <a href="javascript:x()">b</a><img src="x" onerror="x()"><style>*{}</style>
       <form action="https://e.com"><button>c</button></form><svg onload="x()"></svg>`,
    ),
  );
  expect(html).not.toMatch(/onclick|style|script|iframe|onerror|form|button|svg/);
  expect(html).toContain('<p>a</p>');
});
