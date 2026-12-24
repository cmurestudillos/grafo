import type { Language } from './types';

export const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD';
export const DEFAULT_TIME_FORMAT = 'HH:mm';

/** Lo que va entre corchetes se copia tal cual. */
const TOKENS = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|m|ss|s/g;

/** Fecha local con un formato como `YYYY-MM-DD` o `dddd, D [de] MMMM`. */
export function formatDate(date: Date, format: string, language: Language): string {
  const named = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(language, options).format(date);
  const two = (value: number): string => String(value).padStart(2, '0');
  return format.replace(TOKENS, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case 'YYYY':
        return String(date.getFullYear()).padStart(4, '0');
      case 'YY':
        return two(date.getFullYear() % 100);
      case 'MMMM':
        return named({ month: 'long' });
      case 'MMM':
        return named({ month: 'short' });
      case 'MM':
        return two(date.getMonth() + 1);
      case 'M':
        return String(date.getMonth() + 1);
      case 'DD':
        return two(date.getDate());
      case 'D':
        return String(date.getDate());
      case 'dddd':
        return named({ weekday: 'long' });
      case 'ddd':
        return named({ weekday: 'short' });
      case 'HH':
        return two(date.getHours());
      case 'H':
        return String(date.getHours());
      case 'mm':
        return two(date.getMinutes());
      case 'm':
        return String(date.getMinutes());
      case 'ss':
        return two(date.getSeconds());
      default:
        return String(date.getSeconds());
    }
  });
}
