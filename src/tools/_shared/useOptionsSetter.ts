import { useRef } from 'react';

/**
 * Returns a `set(patch)` that merges into the *latest* options, even when
 * two updates happen before React re-renders (e.g. an editor's initial crop
 * landing at the same moment as a user's selection). Without this, the
 * second update would be built from stale props and undo the first.
 */
export function useOptionsSetter<T extends object>(current: T, onChange: (next: T) => void): (patch: Partial<T>) => void {
  const latest = useRef(current);
  // Each render reflects every committed update, so re-sync here.
  latest.current = current;
  return (patch) => {
    latest.current = { ...latest.current, ...patch };
    onChange(latest.current);
  };
}
