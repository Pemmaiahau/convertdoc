import type { Locale } from '@/i18n/types';
import type { FaqItem, ToolDefinition } from './types';

export interface LocalizedToolCopy {
  name: string;
  tagline: string;
  description: string;
  howTo: readonly string[];
  faq: readonly FaqItem[];
}

/**
 * Localised copy for a tool. English comes from the registry; other locales
 * override field-by-field from `src/i18n/tools.<locale>.ts`.
 */
export async function getToolCopy(tool: ToolDefinition, locale: Locale): Promise<LocalizedToolCopy> {
  const base: LocalizedToolCopy = {
    name: tool.name,
    tagline: tool.tagline,
    description: tool.description,
    howTo: tool.howTo,
    faq: tool.faq,
  };
  if (locale === 'en') return base;
  if (locale === 'hi') {
    const { toolsHi } = await import('@/i18n/tools.hi');
    const o = toolsHi[tool.slug];
    if (!o) return base;
    return {
      name: o.name ?? base.name,
      tagline: o.tagline ?? base.tagline,
      description: o.description ?? base.description,
      howTo: o.howTo ?? base.howTo,
      faq: o.faq ?? base.faq,
    };
  }
  return base;
}
