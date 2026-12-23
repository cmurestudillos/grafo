import type { Language } from '../types';
import { en } from './en';
import { es, type Messages } from './es';

export type { Messages };

const MESSAGES: Record<Language, Messages> = { es, en };

export function messagesFor(language: Language): Messages {
  return MESSAGES[language];
}

/** Español para cualquier variante de `es`; inglés para el resto. */
export function languageFromLocale(locale: string): Language {
  return /^es\b/i.test(locale) ? 'es' : 'en';
}
