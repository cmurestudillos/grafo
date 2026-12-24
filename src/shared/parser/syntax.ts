/** Plugin de remark con la sintaxis propia de las notas: wikilinks, embeds, tags y `$fórmulas$`. */
import type { Extension as FromMarkdownExtension } from 'mdast-util-from-markdown';
import type { Literal } from 'mdast';
import type { Code, Construct, Extension, State } from 'micromark-util-types';
import type { Processor } from 'unified';
import { parseLinkText, type LinkText } from './linkText';

/** `[[nota]]`, o `![[nota]]` si `embed`. `value` es el texto original completo. */
export interface Wikilink extends Literal, LinkText {
  type: 'wikilink';
  embed: boolean;
}

/** `#tag`. `value` va sin la almohadilla. */
export interface Tag extends Literal {
  type: 'tag';
}

declare module 'mdast' {
  interface PhrasingContentMap {
    wikilink: Wikilink;
    tag: Tag;
  }
  interface RootContentMap {
    wikilink: Wikilink;
    tag: Tag;
  }
}

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    wikilink: 'wikilink';
    tag: 'tag';
    dollarMath: 'dollarMath';
  }
}

const EXCLAMATION = 33;
const HASH = 35;
const DOLLAR = 36;
const BACKSLASH = 92;
const OPEN = 91;
const CLOSE = 93;

const TAG_CHARACTER = /[\p{L}\p{M}\p{N}\p{So}_/-]|\u200d/u;
const TAG = /^(?=.*[^\d/])(?:[\p{L}\p{M}\p{N}\p{So}\u{1f3fb}-\u{1f3ff}_/-]|\u200d)+$/u;
/** Un tag va al principio, tras un espacio o tras una marca de énfasis. */
const BEFORE_TAG = /[\s*_~]/;

/** Los tags necesitan algo más que cifras: `#123` no lo es. */
export function isTag(name: string): boolean {
  return TAG.test(name);
}

// micromark representa los saltos de línea con códigos negativos por debajo de -2.
const isLineEnd = (code: Code): boolean => code === null || code < -2;

const wikilink: Construct = {
  name: 'wikilink',
  tokenize(effects, ok, nok) {
    const start: State = (code) => {
      effects.enter('wikilink');
      if (code !== EXCLAMATION) return openFirst(code);
      effects.consume(code);
      return openFirst;
    };
    const openFirst: State = (code) => {
      if (code !== OPEN) return nok(code);
      effects.consume(code);
      return openSecond;
    };
    const openSecond: State = (code) => {
      if (code !== OPEN) return nok(code);
      effects.consume(code);
      return first;
    };
    const first: State = (code) => (code === CLOSE ? nok(code) : content(code));
    const content: State = (code) => {
      if (isLineEnd(code) || code === OPEN) return nok(code);
      effects.consume(code);
      return code === CLOSE ? close : content;
    };
    const close: State = (code) => {
      if (code !== CLOSE) return nok(code);
      effects.consume(code);
      effects.exit('wikilink');
      return ok;
    };
    return start;
  },
};

const tag: Construct = {
  name: 'tag',
  previous: (code) => code === null || code < 0 || BEFORE_TAG.test(String.fromCharCode(code)),
  tokenize(effects, ok, nok) {
    let hasNonDigit = false;
    const start: State = (code) => {
      effects.enter('tag');
      effects.consume(code);
      return first;
    };
    const first: State = (code) => (code !== null && isTagCode(code) ? rest(code) : nok(code));
    const rest: State = (code) => {
      if (code !== null && isTagCode(code)) {
        hasNonDigit ||= !/[\d/]/.test(String.fromCharCode(code));
        effects.consume(code);
        return rest;
      }
      // `#uno#dos` no es un tag seguido de otro.
      if (!hasNonDigit || code === HASH) return nok(code);
      effects.exit('tag');
      return ok(code);
    };
    return start;
  },
};

/**
 * `$x$`. El contenido no empieza ni acaba en espacio y detrás no va una cifra, para no confundir
 * precios como «entre $5 y $10» con fórmulas.
 */
const dollarMath: Construct = {
  name: 'dollarMath',
  previous: (code) => code !== DOLLAR,
  tokenize(effects, ok, nok) {
    let afterSpace = false;
    const isSpace = (code: Code): boolean => code === 32 || (code !== null && code < 0);
    const start: State = (code) => {
      effects.enter('dollarMath');
      effects.consume(code);
      return first;
    };
    const first: State = (code) => (code === DOLLAR || isSpace(code) ? nok(code) : content(code));
    const content: State = (code) => {
      if (isLineEnd(code)) return nok(code);
      if (code === DOLLAR) {
        if (afterSpace) return nok(code);
        effects.consume(code);
        return after;
      }
      afterSpace = isSpace(code);
      effects.consume(code);
      return code === BACKSLASH ? escaped : content;
    };
    const escaped: State = (code) => {
      if (isLineEnd(code)) return nok(code);
      afterSpace = false;
      effects.consume(code);
      return content;
    };
    const after: State = (code) => {
      if (code === DOLLAR || (code !== null && code >= 48 && code <= 57)) return nok(code);
      effects.exit('dollarMath');
      return ok(code);
    };
    return start;
  },
};

function isTagCode(code: number): boolean {
  if (code < 0) return false;
  // Los emojis llegan partidos en dos mitades.
  const isSurrogate = code >= 0xd800 && code <= 0xdfff;
  return isSurrogate || TAG_CHARACTER.test(String.fromCharCode(code));
}

const syntax: Extension = {
  text: { [EXCLAMATION]: wikilink, [OPEN]: wikilink, [HASH]: tag, [DOLLAR]: dollarMath },
};

const fromMarkdown: FromMarkdownExtension = {
  enter: {
    wikilink(token) {
      const value = this.sliceSerialize(token);
      const embed = value.startsWith('!');
      const link = parseLinkText(value.slice(embed ? 3 : 2, -2));
      this.enter({ type: 'wikilink', value, embed, ...link }, token);
    },
    tag(token) {
      this.enter({ type: 'tag', value: this.sliceSerialize(token).slice(1) }, token);
    },
    dollarMath(token) {
      this.enter({ type: 'inlineMath', value: this.sliceSerialize(token).slice(1, -1) }, token);
    },
  },
  exit: {
    wikilink(token) {
      this.exit(token);
    },
    tag(token) {
      this.exit(token);
    },
    dollarMath(token) {
      this.exit(token);
    },
  },
};

export function remarkGrafo(this: Processor): void {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(syntax);
  (data.fromMarkdownExtensions ??= []).push(fromMarkdown);
}
