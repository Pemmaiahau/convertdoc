import { iconMarkup } from '../icons';

export interface IconProps {
  name: string;
  size?: number;
  className?: string;
  /** Accessible label; omit for decorative icons. */
  label?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, className, label, strokeWidth = 2 }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
      focusable="false"
      dangerouslySetInnerHTML={{ __html: iconMarkup(name) }}
    />
  );
}
