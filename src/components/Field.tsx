import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'

const FIELD =
  'w-full rounded-[var(--radius-field)] border bg-[#fbfaf7] text-ink outline-none transition-[border-color,box-shadow,background-color] duration-150 focus:bg-white disabled:opacity-50'

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }

export const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput(
  { invalid, className = '', ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={`${FIELD} h-11 px-3 text-[15px] ${
        invalid
          ? 'border-danger/60 focus:shadow-[0_0_0_3px_rgb(194_55_47/0.14)]'
          : 'border-line-strong focus:border-accent/60 focus:shadow-[0_0_0_3px_rgb(15_122_90/0.12)]'
      } ${className}`}
      {...rest}
    />
  )
})

type FieldProps = {
  label: string
  htmlFor?: string
  hint?: string
  error?: string
  children: ReactNode
  className?: string
}

/** Label, optional hint, control and an inline error. */
export function Field({ label, htmlFor, hint, error, children, className = '' }: FieldProps) {
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[12px] font-semibold text-ink-2">
          {label}
        </label>
        {hint && <span className="text-[11px] text-muted">{hint}</span>}
      </div>
      {children}
      {error && <p className="mt-1 text-[12px] text-danger">{error}</p>}
    </div>
  )
}
