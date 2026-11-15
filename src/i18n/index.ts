import { en, type Dictionary } from './en';
import { hi } from './hi';
import { DEFAULT_LOCALE, LOCALES, type Locale } from './types';

export * from './types';
export type { Dictionary };

const dictionaries: Record<Locale, unknown> = { en, hi };

/** Deep-merge `partial` over `base` (arrays are replaced, not merged). */
function merge<T>(base: T, partial: unknown): T {
  if (partial == null || typeof partial !== 'object' || Array.isArray(partial)) {
    return (partial ?? base) as T;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(partial as Record<string, unknown>)) {
    const current = out[k];
    out[k] =
      current != null && typeof current === 'object' && !Array.isArray(current)
        ? merge(current, v)
        : (v ?? current);
  }
  return out as T;
}

const cache = new Map<Locale, Dictionary>();

/** Full dictionary for a locale, with English filling any gaps. */
export function getDictionary(locale: Locale): Dictionary {
  let dict = cache.get(locale);
  if (!dict) {
    dict = locale === DEFAULT_LOCALE ? en : merge(en, dictionaries[locale]);
    cache.set(locale, dict);
  }
  return dict;
}

/** Replace `{var}` placeholders. Unknown placeholders are left untouched. */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
}

export function isLocale(value: string | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

/** Locale from a pathname such as `/hi/resize-image` → 'hi'. */
export function getLocaleFromPath(pathname: string): Locale {
  const first = pathname.split('/').filter(Boolean)[0];
  return isLocale(first) ? first : DEFAULT_LOCALE;
}

/** Build a localised path. English (default) is unprefixed. */
export function localePath(locale: Locale, path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return clean === '/' ? '/' : clean.replace(/\/$/, '');
  return clean === '/' ? `/${locale}` : `/${locale}${clean}`.replace(/\/$/, '');
}

/** Swap the locale of an existing path, keeping the rest. */
export function switchLocalePath(pathname: string, to: Locale): string {
  const parts = pathname.split('/').filter(Boolean);
  if (isLocale(parts[0])) parts.shift();
  return localePath(to, `/${parts.join('/')}`);
}
