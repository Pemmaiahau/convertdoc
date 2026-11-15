import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { IconButton } from './Button';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const toneClass: Record<AlertTone, string> = {
  info: 'bg-primary-soft text-fg border-primary/30',
  success: 'bg-success-soft text-fg border-success/30',
  warning: 'bg-warning-soft text-fg border-warning/40',
  danger: 'bg-danger-soft text-fg border-danger/40',
};
const toneIcon: Record<AlertTone, string> = { info: 'info', success: 'check', warning: 'alert', danger: 'alert' };

export function Alert({
  tone = 'info',
  children,
  onDismiss,
  dismissLabel = 'Dismiss',
  className,
}: {
  tone?: AlertTone;
  children: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={clsx('flex items-start gap-3 rounded-xl border px-3 py-2.5 text-sm', toneClass[tone], className)}
    >
      <Icon name={toneIcon[tone]} size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss ? <IconButton icon="x" label={dismissLabel} onClick={onDismiss} className="-my-2 -mr-2 h-9 w-9" size={16} /> : null}
    </div>
  );
}
