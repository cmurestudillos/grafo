/** Piezas que necesitan una biblioteca aparte: código, fórmulas y diagramas. */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { ThemedToken } from 'shiki/core';
import type { Messages } from '../../../shared/i18n';
import type { Diagram } from './diagram';

/** Por encima de este tamaño, resaltar el código pararía la ventana. */
const MAX_HIGHLIGHTED = 50_000;

const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;

export function CodeBlock({
  code,
  language,
  messages,
}: {
  code: string;
  language: string | undefined;
  messages: Messages;
}) {
  const [result, setResult] = useState<{ code: string; tokens: ThemedToken[][] } | null>(null);

  useEffect(() => {
    if (language === undefined || code.length > MAX_HIGHLIGHTED) return;
    let isCurrent = true;
    void import('./highlight')
      .then(({ highlight }) => highlight(code, language))
      .then((tokens) => {
        if (isCurrent && tokens) setResult({ code, tokens });
      })
      .catch((error: unknown) => {
        // Sin colores el código se sigue leyendo.
        console.error('[code]', error);
      });
    return () => {
      isCurrent = false;
    };
  }, [code, language]);

  const tokens = result?.code === code ? result.tokens : null;
  return (
    <div className="code-block">
      <div className="code-bar">
        <small>{language}</small>
        <button type="button" onClick={() => void navigator.clipboard.writeText(code)}>
          {messages.copyCode}
        </button>
      </div>
      <pre>
        <code>
          {tokens
            ? tokens.map((line, index) => (
                <span key={index}>
                  {line.map((token, position) => (
                    <span key={position} style={styleOf(token)}>
                      {token.content}
                    </span>
                  ))}
                  {'\n'}
                </span>
              ))
            : code}
        </code>
      </pre>
    </div>
  );
}

function styleOf({ color, fontStyle }: ThemedToken): CSSProperties {
  // Shiki usa -1 para «sin definir».
  const flags = Math.max(0, fontStyle ?? 0);
  return {
    ...(color !== undefined && { color }),
    ...((flags & ITALIC) !== 0 && { fontStyle: 'italic' }),
    ...((flags & BOLD) !== 0 && { fontWeight: 700 }),
    ...((flags & UNDERLINE) !== 0 && { textDecoration: 'underline' }),
  };
}

let katex: Promise<typeof import('./katex')> | undefined;

/**
 * Una sola carga para todas las fórmulas: cada `import()` recorre la página en busca de sus
 * estilos, y con miles de fórmulas eso tarda segundos.
 */
function loadKatex(): Promise<typeof import('./katex')> {
  katex ??= import('./katex').catch((error: unknown) => {
    katex = undefined;
    throw error;
  });
  return katex;
}

export function Formula({ tex, isDisplay }: { tex: string; isDisplay: boolean }) {
  const host = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let isCurrent = true;
    void loadKatex()
      .then(({ renderMath }) => {
        if (isCurrent && host.current) renderMath(tex, host.current, isDisplay);
      })
      .catch((error: unknown) => {
        console.error('[math]', error);
        if (isCurrent && host.current) host.current.textContent = tex;
      });
    return () => {
      isCurrent = false;
    };
  }, [tex, isDisplay]);

  return <span ref={host} className={isDisplay ? 'math display' : 'math'} />;
}

const darkScheme = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)');

function subscribeToScheme(listener: () => void): () => void {
  const query = darkScheme();
  query.addEventListener('change', listener);
  return () => {
    query.removeEventListener('change', listener);
  };
}

export function DiagramBlock({ code, messages }: { code: string; messages: Messages }) {
  const isDark = useSyncExternalStore(subscribeToScheme, () => darkScheme().matches);
  const [result, setResult] = useState<Diagram | { error: string } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void import('./diagram')
      .then(({ renderDiagram }) => renderDiagram(code, isDark))
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : '' }))
      .then((next) => {
        if (isCurrent) setResult(next);
      });
    return () => {
      isCurrent = false;
    };
  }, [code, isDark]);

  if (result === null) return <pre className="diagram-source">{code}</pre>;
  if ('error' in result) {
    return (
      <div className="diagram-failed">
        <p>{messages.diagramFailed}</p>
        <pre>{result.error}</pre>
        <pre className="diagram-source">{code}</pre>
      </div>
    );
  }
  return (
    <img
      className="diagram"
      src={result.url}
      width={result.width}
      height={result.height}
      alt={messages.diagram}
      draggable={false}
    />
  );
}
