import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, formatDate } from './dates';
import type { DailySettings } from './organization';
import { isValidName, joinPath } from './paths';
import type { Language } from './types';

export interface TemplateContext {
  title: string;
  now: Date;
  language: Language;
}

const VARIABLE = /\{\{\s*(date|time|title)\s*(?::([^}]*))?\}\}/gi;

/** Sustituye `{{date}}`, `{{time}}` y `{{title}}`. Lo que no conoce se queda como está. */
export function fillTemplate(text: string, { title, now, language }: TemplateContext): string {
  return text.replace(VARIABLE, (_whole, name: string, format: string | undefined) => {
    const wanted = format?.trim();
    switch (name.toLowerCase()) {
      case 'title':
        return title;
      case 'time':
        return formatDate(now, wanted || DEFAULT_TIME_FORMAT, language);
      default:
        return formatDate(now, wanted || DEFAULT_DATE_FORMAT, language);
    }
  });
}

/** Ruta de la nota de ese día. `null` si el formato no da un nombre de archivo válido. */
export function dailyNotePath(
  { folder, format }: Pick<DailySettings, 'folder' | 'format'>,
  now: Date,
  language: Language,
): string | null {
  const name = formatDate(now, format.trim() || DEFAULT_DATE_FORMAT, language);
  const path = `${joinPath(folder.trim().replace(/^\/+|\/+$/g, ''), name)}.md`;
  return path.split('/').every(isValidName) && isValidName(name.split('/').at(-1) ?? '')
    ? path
    : null;
}
