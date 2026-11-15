import { clsx } from 'clsx';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

interface FieldWrapProps {
  label: string;
  help?: string;
  error?: string;
  id: string;
  className?: string;
  children: ReactNode;
  inline?: boolean;
}

function FieldWrap({ label, help, error, id, className, children, inline }: FieldWrapProps) {
  return (
    <div className={clsx(inline ? 'flex items-center justify-between gap-3' : 'flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
      </label>
      {children}
      {help && !error ? (
        <p id={`${id}-help`} className="text-xs text-fg-subtle">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  'h-11 w-full rounded-xl border border-border-strong bg-surface px-3 text-sm text-fg placeholder:text-fg-subtle focus:border-primary disabled:opacity-50';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  help?: string;
  error?: string;
  id?: string;
  suffix?: ReactNode;
  wrapClassName?: string;
}

export function Input({ label, help, error, id, suffix, className, wrapClassName, ...rest }: InputProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap label={label} help={help} error={error} id={fid} className={wrapClassName}>
      <div className="relative">
        <input
          id={fid}
          className={clsx(inputClass, suffix && 'pr-12', className)}
          aria-describedby={error ? `${fid}-error` : help ? `${fid}-help` : undefined}
          aria-invalid={error ? true : undefined}
          {...rest}
        />
        {suffix ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-fg-subtle">{suffix}</span> : null}
      </div>
    </FieldWrap>
  );
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  help?: string;
  error?: string;
  id?: string;
  options: { value: string; label: string; disabled?: boolean }[];
  wrapClassName?: string;
}

export function Select({ label, help, error, id, options, className, wrapClassName, ...rest }: SelectProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldWrap label={label} help={help} error={error} id={fid} className={wrapClassName}>
      <select
        id={fid}
        className={clsx(inputClass, 'appearance-none bg-no-repeat pr-9', className)}
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
          backgroundPosition: 'right 0.75rem center',
        }}
        aria-describedby={error ? `${fid}-error` : help ? `${fid}-help` : undefined}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldWrap>
  );
}

export interface SliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type' | 'value' | 'onChange'> {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  id?: string;
  format?: (v: number) => string;
  help?: string;
}

export function Slider({ label, value, onChange, min = 0, max = 100, step = 1, id, format, help, className, ...rest }: SliderProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between">
        <label htmlFor={fid} className="text-sm font-medium text-fg">
          {label}
        </label>
        <output htmlFor={fid} className="text-sm tabular-nums text-fg-muted">
          {format ? format(value) : value}
        </output>
      </div>
      <input
        id={fid}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full accent-[var(--color-primary)]"
        aria-describedby={help ? `${fid}-help` : undefined}
        {...rest}
      />
      {help ? (
        <p id={`${fid}-help`} className="text-xs text-fg-subtle">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  help?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

export function Switch({ label, checked, onChange, help, id, disabled, className, 'data-testid': testId }: SwitchProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={clsx('flex items-center justify-between gap-3', className)}>
      <div className="flex flex-col">
        <label htmlFor={fid} className="text-sm font-medium text-fg">
          {label}
        </label>
        {help ? (
          <span id={`${fid}-help`} className="text-xs text-fg-subtle">
            {help}
          </span>
        ) : null}
      </div>
      <button
        id={fid}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={help ? `${fid}-help` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        data-testid={testId}
        className={clsx(
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
          'before:absolute before:-inset-2 before:content-[""]', // enlarge touch target to 44px
          checked ? 'bg-primary' : 'bg-surface-3',
        )}
      >
        <span
          className={clsx(
            'inline-block h-5 w-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </div>
  );
}

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: string }[];
  className?: string;
  'data-testid'?: string;
}

/** Radio-group styled as a segmented control. */
export function Segmented<T extends string>({ label, value, onChange, options, className, 'data-testid': testId }: SegmentedProps<T>) {
  const id = useId();
  return (
    <fieldset className={clsx('flex flex-col gap-1.5', className)} data-testid={testId}>
      <legend id={id} className="text-sm font-medium text-fg">{label}</legend>
      <div role="radiogroup" aria-labelledby={id} className="grid auto-cols-fr grid-flow-col rounded-xl bg-surface-2 p-1">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.value)}
              className={clsx(
                'h-9 rounded-lg px-2 text-sm font-medium transition-colors',
                active ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg',
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
