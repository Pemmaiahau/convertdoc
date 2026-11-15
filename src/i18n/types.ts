export type Locale = 'en' | 'hi';
export const LOCALES: readonly Locale[] = ['en', 'hi'] as const;
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_META: Record<Locale, { label: string; nativeLabel: string; htmlLang: string; dir: 'ltr' | 'rtl' }> = {
  en: { label: 'English', nativeLabel: 'English', htmlLang: 'en', dir: 'ltr' },
  hi: { label: 'Hindi', nativeLabel: 'हिन्दी', htmlLang: 'hi', dir: 'ltr' },
};
