import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'pf:';

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function write<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota or private mode: ignore */
  }
}

function erase(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/**
 * useState that persists to localStorage under `pf:<key>`. Starts with the
 * defaults on the server and during hydration, then loads the stored value
 * (avoids hydration mismatches). `reset()` restores and clears the defaults.
 */
export function useSettings<T extends object>(key: string, defaults: T): [T, (next: T | ((prev: T) => T)) => void, () => void] {
  const [value, setValue] = useState<T>(defaults);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const stored = read<Partial<T>>(key);
    if (stored) setValue({ ...defaults, ...stored });
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        write(key, resolved);
        return resolved;
      });
    },
    [key],
  );

  const reset = useCallback(() => {
    erase(key);
    setValue(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Expose `loaded` via a symbol-free trick: consumers rarely need it; keep API simple.
  void loaded;
  return [value, set, reset];
}

/** Clear every PixelFit setting (used by "Reset to defaults" on the settings page). */
export function clearAllSettings(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
