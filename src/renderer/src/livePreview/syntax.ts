/** Sintaxis propia de las notas para el analizador incremental de CodeMirror. */
import type { markdown } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
import { isTag } from '../../../shared/parser/syntax';

type Extensions = NonNullable<NonNullable<Parameters<typeof markdown>[0]>['extensions']>;

const WIKILINK = /^!?\[\[[^[\]\r\n]+\]\]/;
const FOOTNOTE = /^\[\^[^\]\s]+\]/;
const DISPLAY_MATH = /^\$\$(?!\$)[^$\r\n]+\$\$(?!\$)/;
// Las mismas reglas que `dollarMath` en el parser de las notas.
const DOLLAR_MATH = /^\$(?![\s$])(?:\\[^\r\n]|[^\\$\r\n])+\$(?![\d$])/;
const TAG = /^#((?:[\p{L}\p{M}\p{N}\p{So}\u{1f3fb}-\u{1f3ff}_/-]|\u200d)+)(?!#)/u;
const MATH_FENCE = /^\$\$[^$]*$/;

const EXCLAMATION = 33;
const HASH = 35;
const DOLLAR = 36;
const OPEN = 91;

/** Ningún elemento en línea es tan largo: evita releer párrafos enormes. */
const MAX_INLINE = 2_000;

export const noteSyntax: Extensions = {
  defineNodes: [
    { name: 'Wikilink', style: tags.link },
    { name: 'FootnoteReference', style: tags.link },
    { name: 'HashTag', style: tags.link },
    { name: 'InlineMath', style: tags.monospace },
    { name: 'BlockMath', block: true, style: tags.monospace },
  ],
  parseInline: [
    {
      name: 'Wikilink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== OPEN && next !== EXCLAMATION) return -1;
        const text = cx.slice(pos, Math.min(cx.end, pos + MAX_INLINE));
        const link = WIKILINK.exec(text)?.[0];
        if (link !== undefined) return cx.addElement(cx.elt('Wikilink', pos, pos + link.length));
        const note = FOOTNOTE.exec(text)?.[0];
        if (note === undefined) return -1;
        return cx.addElement(cx.elt('FootnoteReference', pos, pos + note.length));
      },
    },
    {
      name: 'InlineMath',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== DOLLAR || (pos > cx.offset && cx.char(pos - 1) === DOLLAR)) return -1;
        const text = cx.slice(pos, Math.min(cx.end, pos + MAX_INLINE));
        const single = DOLLAR_MATH.exec(text)?.[0];
        const isPrice = single !== undefined && /[^\\]\s\$$/.test(single);
        const math = DISPLAY_MATH.exec(text)?.[0] ?? (isPrice ? undefined : single);
        if (math === undefined) return -1;
        return cx.addElement(cx.elt('InlineMath', pos, pos + math.length));
      },
    },
    {
      name: 'HashTag',
      parse(cx, next, pos) {
        if (next !== HASH) return -1;
        if (pos > cx.offset && !/[\s*_~]/.test(String.fromCharCode(cx.char(pos - 1)))) return -1;
        const tag = TAG.exec(cx.slice(pos, Math.min(cx.end, pos + MAX_INLINE)))?.[1];
        if (tag === undefined || !isTag(tag)) return -1;
        return cx.addElement(cx.elt('HashTag', pos, pos + tag.length + 1));
      },
    },
  ],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'FencedCode',
      parse(cx, line) {
        // Dentro de citas y listas no se pinta: basta con el primer nivel.
        if (cx.depth > 1 || !MATH_FENCE.test(line.text.slice(line.pos))) return false;
        const from = cx.lineStart + line.pos;
        let to = cx.lineStart + line.text.length;
        while (cx.nextLine()) {
          to = cx.lineStart + line.text.length;
          if (/^\$\$\s*$/.test(line.text.slice(line.pos))) {
            cx.nextLine();
            break;
          }
        }
        cx.addElement(cx.elt('BlockMath', from, to));
        return true;
      },
      endLeaf: (cx, line) => cx.depth === 1 && MATH_FENCE.test(line.text.slice(line.pos)),
    },
  ],
};
