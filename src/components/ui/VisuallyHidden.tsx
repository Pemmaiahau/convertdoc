import type { ReactNode } from 'react';

/** Live region for screen-reader announcements (progress, errors). */
export function LiveRegion({ children, assertive = false }: { children: ReactNode; assertive?: boolean }) {
  return (
    <div className="sr-only" aria-live={assertive ? 'assertive' : 'polite'} aria-atomic="true">
      {children}
    </div>
  );
}
