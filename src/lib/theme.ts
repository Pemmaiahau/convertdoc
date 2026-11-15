export type ThemeMode = 'light' | 'dark' | 'system';
const KEY = 'pf-theme';

export function getThemeMode(): ThemeMode {
  if (typeof document === 'undefined') return 'system';
  const attr = document.documentElement.getAttribute('data-theme-mode');
  return attr === 'light' || attr === 'dark' ? attr : 'system';
}

/** Persist and apply a theme mode. The inline theme-init script listens for the event. */
export function setThemeMode(mode: ThemeMode): void {
  try {
    if (mode === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('pf-theme-change', { detail: mode }));
}
