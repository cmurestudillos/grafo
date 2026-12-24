import { useState } from 'react';
import type { Messages } from '../../../shared/i18n';
import { imageTypeOf, imageUrl, parseImageSize } from '../../../shared/images';
import { decodeUrl, EXTERNAL_URL } from '../../../shared/parser';
import { useAppStore } from '../store';
import { useResolvedLink } from './links';

/** Imágenes de internet que el usuario ha cargado, hasta que se cierre la ventana. */
const loaded = new Map<string, string>();

/** `alt` puede llevar el tamaño al final: `![foto|300](foto.png)`. */
export function Image({
  src,
  alt,
  source,
  messages,
}: {
  src: string;
  alt: string;
  source: string;
  messages: Messages;
}) {
  const pipe = alt.lastIndexOf('|');
  const size = parseImageSize(alt.slice(pipe + 1));
  const label = size ? alt.slice(0, Math.max(0, pipe)) : alt;
  if (EXTERNAL_URL.test(src)) {
    const url = src.startsWith('//') ? `https:${src}` : src;
    return <WebImage key={url} url={url} alt={label} size={size} messages={messages} />;
  }
  return <LinkedImage target={decodeUrl(src)} {...{ source, size, messages }} alt={label} />;
}

type Size = ReturnType<typeof parseImageSize>;

function LinkedImage({
  target,
  alt,
  size,
  source,
  messages,
}: {
  target: string;
  alt: string;
  size: Size;
  source: string;
  messages: Messages;
}) {
  const path = useResolvedLink(source, { kind: 'markdown', target });
  if (path === undefined) return null;
  if (path === null || imageTypeOf(path) === null) {
    return <span className="missing">{messages.brokenLink(target)}</span>;
  }
  return <VaultImage path={path} alt={alt} size={size} messages={messages} />;
}

export function VaultImage({
  path,
  alt,
  size,
  messages,
}: {
  path: string;
  alt: string;
  size: Size;
  messages: Messages;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === path) return <span className="missing">{messages.imageNotLoaded}</span>;
  return (
    <img
      src={imageUrl(path)}
      alt={alt}
      {...size}
      draggable={false}
      onError={() => {
        setFailed(path);
      }}
    />
  );
}

function WebImage({
  url,
  alt,
  size,
  messages,
}: {
  url: string;
  alt: string;
  size: Size;
  messages: Messages;
}) {
  const { loadWebImage } = useAppStore.getState();
  const [data, setData] = useState(() => loaded.get(url));
  const [busy, setBusy] = useState(false);
  if (data !== undefined) return <img src={data} alt={alt} {...size} draggable={false} />;

  const load = async (): Promise<void> => {
    setBusy(true);
    const image = await loadWebImage(url);
    setBusy(false);
    if (image === null) return;
    loaded.set(url, image);
    setData(image);
  };
  return (
    <span className="web-image">
      <span>{alt || messages.webImage}</span>
      <small>{url}</small>
      <button type="button" className="secondary" disabled={busy} onClick={() => void load()}>
        {messages.loadWebImage}
      </button>
    </span>
  );
}
