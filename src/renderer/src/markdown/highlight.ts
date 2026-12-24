/** Resaltado de código con Shiki. Se carga solo cuando hay código que mostrar. */
import { createCssVariablesTheme, createHighlighterCore, type ThemedToken } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';

const THEME = 'grafo';

// El motor de JavaScript evita WebAssembly, que la CSP no permite.
const highlighter = createHighlighterCore({
  themes: [createCssVariablesTheme({ name: THEME, variablePrefix: '--code-', fontStyle: true })],
  langs: [],
  engine: createJavaScriptRegexEngine({ forgiving: true }),
});

/** `null` si el lenguaje no se conoce. */
export async function highlight(code: string, language: string): Promise<ThemedToken[][] | null> {
  const name = language.toLowerCase();
  if (!Object.hasOwn(bundledLanguages, name)) return null;
  const load = bundledLanguages[name as keyof typeof bundledLanguages];
  const shiki = await highlighter;
  await shiki.loadLanguage(load);
  return shiki.codeToTokensBase(code, { lang: name, theme: THEME });
}
