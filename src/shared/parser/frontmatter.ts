import { isScalar, parseDocument, visit } from 'yaml';
import { parseLinkText, type LinkText } from './linkText';
import { isTag } from './syntax';

export interface PropertyLink extends LinkText {
  /** Posición dentro del YAML. */
  start: number;
  end: number;
}

export interface Frontmatter {
  properties: Record<string, unknown>;
  /** El YAML no se puede leer: las propiedades quedan vacías. */
  invalid: boolean;
  aliases: string[];
  tags: string[];
  links: PropertyLink[];
}

const PROPERTY_LINK = /^\s*\[\[([^[\]\n]+)\]\]\s*$/;

export function parseFrontmatter(yaml: string): Frontmatter {
  const empty = { properties: {}, aliases: [], tags: [], links: [] };
  const document = parseDocument(yaml, { uniqueKeys: false, logLevel: 'silent' });
  if (document.errors.length > 0) return { ...empty, invalid: true };

  let value: unknown;
  try {
    value = document.toJS();
    // Un YAML puede contenerse a sí mismo, y eso no se podría guardar ni enviar.
    JSON.stringify(value);
  } catch {
    return { ...empty, invalid: true };
  }
  if (value === null || value === undefined) return { ...empty, invalid: false };
  if (typeof value !== 'object' || Array.isArray(value)) return { ...empty, invalid: true };

  const links: PropertyLink[] = [];
  visit(document, {
    Scalar(key, node) {
      if (key === 'key' || !isScalar(node) || typeof node.value !== 'string' || !node.range) return;
      const content = PROPERTY_LINK.exec(node.value)?.[1];
      if (content === undefined) return;
      const raw = yaml.slice(node.range[0], node.range[1]);
      links.push({
        ...parseLinkText(content),
        start: node.range[0] + raw.indexOf('[['),
        end: node.range[0] + raw.lastIndexOf(']]') + 2,
      });
    },
  });

  const properties = value as Record<string, unknown>;
  return {
    properties,
    invalid: false,
    aliases: [...listOf(properties['aliases'], /,/), ...listOf(properties['alias'], /,/)],
    tags: [...listOf(properties['tags'], /[,\s]+/), ...listOf(properties['tag'], /[,\s]+/)]
      .map((tag) => tag.replace(/^#/, ''))
      .filter(isTag),
    links,
  };
}

/** Admite una lista o un texto con separadores. */
function listOf(value: unknown, separator: RegExp): string[] {
  const items: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(separator)
      : [value];
  return items
    .filter((item) => typeof item === 'string' || typeof item === 'number')
    .map((item) => String(item).trim())
    .filter((item) => item !== '');
}
