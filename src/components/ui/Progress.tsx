import { clsx } from 'clsx';

export interface ProgressProps {
  /** 0..100 */
  value: number;
  label: string;
  /** Show the % text next to the bar. */
  showValue?: boolean;
  tone?: 'primary' | 'success' | 'danger';
  className?: string;
  size?: 'sm' | 'md';
}

export function Progress({ value, label, showValue = false, tone = 'primary', className, size = 'sm' }: ProgressProps) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const bar = tone === 'success' ? 'bg-success' : tone === 'danger' ? 'bg-danger' : 'bg-primary';
  return (
    <div className={clsx('flex items-center gap-2', className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v}
        className={clsx('w-full overflow-hidden rounded-full bg-surface-3', size === 'sm' ? 'h-1.5' : 'h-2.5')}
      >
        <div className={clsx('h-full rounded-full transition-[width] duration-200', bar)} style={{ width: `${v}%` }} />
      </div>
      {showValue ? <span className="w-10 shrink-0 text-right text-xs tabular-nums text-fg-muted">{v}%</span> : null}
    </div>
  );
}
