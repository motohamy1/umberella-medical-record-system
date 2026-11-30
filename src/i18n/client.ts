import type { Locale } from './index';

export const LOCALE_COOKIE = 'umbrella_locale';
export const DEFAULT_LOCALE: Locale = 'ar';

export function getClientLocale(): Locale {
  if (typeof document === 'undefined') return DEFAULT_LOCALE;
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=(ar|en)`));
  return (match?.[1] as Locale | undefined) ?? DEFAULT_LOCALE;
}

export function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
}

export function setClientLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  applyDocumentLocale(locale);
}
