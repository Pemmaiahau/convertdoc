/**
 * Feature flags from PUBLIC_* env vars (baked in at build time).
 * Monetisation hooks are off by default; payments are not implemented.
 */
export const SITE_URL: string = (import.meta.env.PUBLIC_SITE_URL as string | undefined) || 'https://pixelfit.pages.dev';
export const CF_ANALYTICS_TOKEN: string = (import.meta.env.PUBLIC_CF_ANALYTICS_TOKEN as string | undefined) || '';
export const ADS_ENABLED: boolean = import.meta.env.PUBLIC_ADS_ENABLED === 'true';
export const PRO_ENABLED: boolean = import.meta.env.PUBLIC_PRO_ENABLED === 'true';

/** Multiplier applied to tool limits when the Pro flag is on. */
export const PRO_LIMIT_MULTIPLIER = 4;

export function effectiveLimits<T extends { maxFiles: number; maxFileSize: number }>(limits: T): T {
  if (!PRO_ENABLED) return limits;
  return { ...limits, maxFiles: limits.maxFiles * PRO_LIMIT_MULTIPLIER, maxFileSize: limits.maxFileSize * PRO_LIMIT_MULTIPLIER };
}
